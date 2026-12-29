"""The Python side of the notebook runtime: IPython, with its output sent to the page as Jupyter messages.

Loaded by worker.js inside the isolated frame. Everything here runs beside the person's own code, so none of it is a
security boundary: the frame and its header are.
"""

import asyncio
import base64
import builtins
import gzip
import importlib.util
import json
import math
import os
import re
import sys
import time
import types

import js
import pyodide_js
from IPython.core.completer import provisionalcompleter
from IPython.core.displayhook import DisplayHook
from IPython.core.displaypub import DisplayPublisher
from IPython.core.formatters import BaseFormatter
from IPython.core.interactiveshell import InteractiveShell
from pyodide.code import find_imports
from traitlets import ObjectName, Unicode
from traitlets.config import Config

TEXT_LIMIT = 200_000  # characters each of stdout and stderr may print in one cell
BUNDLE_LIMIT = 3_000_000  # characters one displayed result may take
TABLE_ROWS, TABLE_COLUMNS = 500, 50
TABLE = "application/vnd.dataresource+json"
PLOTLY = "application/vnd.plotly.v1+json"
EMPTY = "\ue000"  # app/notebooks.py NULL
# Pure-Python packages Pyodide doesn't ship but notebooks expect. Plotly's version matches the page's plotly.js.
FROM_PYPI = {"plotly": "plotly==7.3.0", "seaborn": "seaborn", "openpyxl": "openpyxl"}

_cell = None
_task = None
_stopped = False


def _send(msg_type, content):
    js.vyPost(json.dumps({"msg_type": msg_type, "parent": _cell, "content": content}, default=str))


# ---------- text ----------


class Stream:
    encoding = "utf-8"
    errors = "replace"
    closed = False

    def __init__(self, name):
        self.name = name
        self.reset()

    def reset(self):
        self.parts, self.sent, self.dropped, self.last, self.waiting = [], 0, 0, 0.0, False

    def write(self, text):
        if not isinstance(text, str):
            raise TypeError(f"write() argument must be str, not {type(text).__name__}")
        room = TEXT_LIMIT - self.sent
        if len(text) > room:
            self.dropped += len(text) - room
        if room > 0 and text:
            self.parts.append(text[:room])
            self.sent += min(len(text), room)
            if time.monotonic() - self.last > 0.05:
                self.flush()
            elif not self.waiting:
                self.waiting = True
                asyncio.get_event_loop().call_later(0.06, self.flush)
        return len(text)

    def writelines(self, lines):
        for line in lines:
            self.write(line)

    def flush(self):
        self.waiting = False
        if self.parts:
            text, self.parts = "".join(self.parts), []
            self.last = time.monotonic()
            _send("stream", {"name": self.name, "text": text})

    def finish(self):
        self.flush()
        if self.dropped:
            _send("stream", {"name": self.name, "text": f"\n[{self.dropped:,} more characters were not shown]\n"})

    def isatty(self):
        return False

    def readable(self):
        return False

    def writable(self):
        return True

    def fileno(self):
        raise OSError("This output has no file number")


OUT, ERR = Stream("stdout"), Stream("stderr")


def _flush():
    OUT.flush()
    ERR.flush()


_real_sleep = time.sleep


def _sleep(seconds):
    """time.sleep that shows what was printed first and can be interrupted."""
    _flush()
    end = time.monotonic() + seconds
    while (left := end - time.monotonic()) > 0:
        _real_sleep(min(left, 0.05))


# ---------- results ----------


def _bundle(data):
    out = {}
    for kind, value in data.items():
        if isinstance(value, bytes):
            value = base64.b64encode(value).decode()
        size = len(value) if isinstance(value, str) else len(json.dumps(value, default=str))
        if size > BUNDLE_LIMIT:
            out.setdefault("text/plain", f"[This result is too large to show: {size / 1e6:.1f} MB]")
        else:
            out[kind] = value
    return out


def _publish(data, metadata=None):
    _flush()
    _send("display_data", {"data": _bundle(data), "metadata": metadata or {}})


class Publisher(DisplayPublisher):
    def publish(self, data, metadata=None, *, transient=None, update=False, **_):
        _flush()
        _send("update_display_data" if update else "display_data", {"data": _bundle(data), "metadata": metadata or {}, "transient": transient or {}})

    def clear_output(self, wait=False):
        _flush()
        _send("clear_output", {"wait": wait})


class Hook(DisplayHook):
    def write_output_prompt(self):
        pass

    def write_format_data(self, format_dict, md_dict=None):
        _flush()
        _send("execute_result", {"data": _bundle(format_dict), "metadata": md_dict or {}, "execution_count": self.shell.execution_count})

    def finish_displayhook(self):
        pass


def _plain(v):
    if v is None or isinstance(v, (bool, int, str)):
        return v if not isinstance(v, int) or abs(v) < 2**53 else str(v)
    if isinstance(v, float):
        return v if math.isfinite(v) else (None if math.isnan(v) else str(v))
    if hasattr(v, "item") and getattr(v, "shape", None) == ():
        return _plain(v.item())
    try:
        if v != v:  # NaT
            return None
    except Exception:  # pandas.NA refuses to be a yes or no
        return None
    return str(v)[:500]


def _pandas_table(df):
    import pandas as pd

    part = df.iloc[:TABLE_ROWS, :TABLE_COLUMNS]
    names, seen = [], {}
    for c in part.columns:
        name = " / ".join(map(str, c)) if isinstance(c, tuple) else str(c)
        seen[name] = seen.get(name, 0) + 1
        names.append(name if seen[name] == 1 else f"{name} ({seen[name]})")
    columns = [part.iloc[:, i].astype(object).tolist() for i in range(len(names))]
    if not (isinstance(df.index, pd.RangeIndex) and df.index.start == 0 and df.index.step == 1 and df.index.name is None):
        label = str(df.index.name) if df.index.name is not None else "index"
        while label in names:
            label += "_"
        names.insert(0, label)
        columns.insert(0, [str(v) if isinstance(v, tuple) else v for v in part.index.tolist()])
    return _table(names, columns, df.shape)


def _polars_table(df):
    part = df[:TABLE_ROWS, :TABLE_COLUMNS]
    return _table(part.columns, [part[c].to_list() for c in part.columns], df.shape)


def _table(names, columns, shape):
    rows = [dict(zip(names, map(_plain, values))) for values in zip(*columns)]
    return {"schema": {"fields": [{"name": n} for n in names]}, "data": rows, "shape": list(shape)}


class TableFormatter(BaseFormatter):
    format_type = Unicode(TABLE)
    print_method = ObjectName("_repr_vyuham_table_")
    _return_type = dict


# ---------- charts ----------

_BACKEND = '''
from matplotlib.backend_bases import FigureManagerBase as FigureManager
from matplotlib.backends.backend_agg import FigureCanvasAgg as FigureCanvas


def show(*args, **kwargs):
    import vyuham_kernel

    vyuham_kernel.show_figures()
'''


def show_figures():
    """Show and close matplotlib's open figures: at plt.show(), and at the end of a cell."""
    plt = sys.modules.get("matplotlib.pyplot")
    if plt is None or not hasattr(plt, "get_fignums"):
        return
    import io

    for number in plt.get_fignums():
        figure, png = plt.figure(number), io.BytesIO()
        if figure.get_axes() or figure.lines or figure.patches:
            figure.savefig(png, format="png", bbox_inches="tight", dpi=110)
            _publish({"image/png": png.getvalue(), "text/plain": f"<Figure with {len(figure.axes)} axes>"})
    plt.close("all")


def _show_plotly(figure, *_, **__):
    drawing = json.loads(figure.to_json())
    _publish({PLOTLY: {"data": drawing.get("data", []), "layout": drawing.get("layout", {})}, "text/plain": "Plotly chart"})


def _set_up_plotly():
    import plotly.io as pio
    from plotly.basedatatypes import BaseFigure

    pio.show = _show_plotly
    BaseFigure.show = BaseFigure._ipython_display_ = _show_plotly


# ---------- the shell ----------


class Shell(InteractiveShell):
    def _showtraceback(self, etype, evalue, stb):
        _flush()
        name, value = etype.__name__, str(evalue)
        if _stopped and name in ("CancelledError", "KeyboardInterrupt"):
            name, value, stb = "KeyboardInterrupt", "You stopped this cell.", []
        _send("error", {"ename": name, "evalue": value[:5000], "traceback": [str(line)[:20_000] for line in stb]})

    def enable_gui(self, gui=None):
        pass

    def system(self, cmd):
        raise OSError("Shell commands can't run here: this Python runs in your browser. To add a package, use %pip install name.")

    getoutput = system


def _no_input(prompt=""):
    raise RuntimeError("input() can't be used here. Put the value in a cell instead.")


_PIP = re.compile(r"^(\s*)[%!]\s*pip3?\s+(\S+)\s*(.*?)\s*$")


def _own_magics(lines):
    """%pip install works through micropip; %matplotlib is already how charts are shown."""
    out = []
    for line in lines:
        m = _PIP.match(line)
        if m and m[2] == "install":
            wanted = [p.strip("\"'") for p in m[3].split() if not p.startswith("-")]
            out.append(f"{m[1]}await __vyuham_install__({wanted!r})\n")
        elif re.match(r"^\s*%matplotlib\b", line):
            out.append(line[: len(line) - len(line.lstrip())] + "pass\n")
        else:
            out.append(line)
    return out


async def _install(packages):
    import micropip

    before = set(micropip.list())
    await micropip.install(packages)
    added = sorted(f"{n} {p.version}" for n, p in micropip.list().items() if n not in before)
    print("Installed " + ", ".join(added) if added else "Already installed")
    if importlib.util.find_spec("plotly"):
        _set_up_plotly()


os.environ["MPLBACKEND"] = "module://vyuham_figures"
with open("/home/vyuham_figures.py", "w") as f:
    f.write(_BACKEND)
builtins.input = _no_input
time.sleep = _sleep

_config = Config()
_config.HistoryManager.enabled = False
Shell.display_pub_class = Publisher
Shell.displayhook_class = Hook
shell = Shell.instance(config=_config)
InteractiveShell._instance = shell
shell.input_transformers_cleanup.append(_own_magics)
_tables = TableFormatter(parent=shell.display_formatter)
for _module, _make in (("pandas", _pandas_table), ("pandas.core.frame", _pandas_table), ("polars.dataframe.frame", _polars_table)):
    _tables.for_type_by_name(_module, "DataFrame", _make)
shell.display_formatter.formatters[TABLE] = _tables
shell.display_formatter.active_types = [*shell.display_formatter.active_types, TABLE]
sys.stdout, sys.stderr = OUT, ERR


# ---------- vyuham.load ----------


async def load(name):
    """A workspace dataset as a pandas DataFrame, by its name: `orders = await vyuham.load("orders")`.

    It holds what you may see in Vyuham (hidden columns are left out, masked ones stay masked), up to the row limit.
    """
    from pyodide.ffi import JsException

    try:
        packed = await js.vyAsk("dataset", name)
    except JsException as e:
        raise LookupError(e.message) from None
    await pyodide_js.loadPackage("pandas")
    import pandas as pd

    with gzip.open(__import__("io").BytesIO(packed.to_bytes()), "rt", encoding="utf-8", newline="") as f:
        head = json.loads(f.readline())
        kinds = {c["name"]: c["type"] for c in head["columns"]}
        dtypes = {"int": "Int64", "float": "float64", "bool": "boolean", "text": "str", "date": "str"}
        df = pd.read_csv(
            f, header=None, names=list(kinds), dtype={n: dtypes[k] for n, k in kinds.items()}, keep_default_na=False, na_values=[EMPTY]
        )
    for column, kind in kinds.items():
        # Plain NumPy types where nothing is empty: every library accepts them.
        if kind in ("int", "bool") and not df[column].isna().any():
            df[column] = df[column].astype("int64" if kind == "int" else "bool")
        elif kind == "date":
            try:
                df[column] = pd.to_datetime(df[column], format="ISO8601")
            except ValueError:
                df[column] = pd.to_datetime(df[column], format="ISO8601", utc=True, errors="coerce")
    if head["total"] > head["rows"]:
        print(f"{head['name']} has {head['total']:,} rows. The first {head['rows']:,} were loaded.")
    return df


vyuham = types.ModuleType("vyuham", "Your Vyuham workspace, from a notebook.")
vyuham.load = load
sys.modules["vyuham"] = vyuham
shell.user_ns.update(vyuham=vyuham, __vyuham_install__=_install)
shell.user_ns_hidden.update(vyuham=vyuham, __vyuham_install__=_install)


# ---------- running ----------


async def _packages(code):
    """Load what the cell imports before running it."""
    try:
        names = find_imports(code)
    except Exception:
        return
    if not names:
        return
    say = lambda text, *_: _send("status", {"detail": text})  # noqa: E731
    await pyodide_js.loadPackagesFromImports(code, messageCallback=say, errorCallback=say)
    missing = [FROM_PYPI[n] for n in names if n in FROM_PYPI and importlib.util.find_spec(n) is None]
    if missing:
        import micropip

        say(f"Installing {', '.join(missing)}")
        await micropip.install(missing)
    if "plotly" in names:
        _set_up_plotly()


def _error_line(error):
    if isinstance(error, SyntaxError):
        return error.lineno
    line, tb, file = None, error.__traceback__, None
    while tb:
        code = tb.tb_frame.f_code
        if tb.tb_frame.f_globals is shell.user_global_ns and code.co_filename in (file or code.co_filename,):
            file, line = code.co_filename, tb.tb_lineno
        tb = tb.tb_next
    return line


async def _run(code):
    problem = None
    try:
        ready = shell.transform_cell(code)
    except Exception:
        ready, problem = code, sys.exc_info()
    if problem is None:
        try:
            await _packages(ready)
        except Exception as e:
            print(f"A package could not be loaded: {e}", file=ERR)
    return await shell.run_cell_async(code, store_history=True, transformed_cell=ready, preprocessing_exc_tuple=problem)


async def execute(code, cell):
    global _cell, _task, _stopped
    _cell, _stopped = cell, False
    OUT.reset()
    ERR.reset()
    count, start = shell.execution_count, time.monotonic()
    reply = {"status": "ok", "line": None}
    try:
        _task = asyncio.ensure_future(_run(code))
        result = await _task
        error = result.error_before_exec or result.error_in_exec
        if error is not None:
            stopped = isinstance(error, (KeyboardInterrupt, asyncio.CancelledError))
            reply = {"status": "aborted" if stopped else "error", "line": _error_line(error)}
        show_figures()
    except (KeyboardInterrupt, asyncio.CancelledError):
        _send("error", {"ename": "KeyboardInterrupt", "evalue": "You stopped this cell.", "traceback": []})
        reply = {"status": "aborted", "line": None}
    except Exception as e:
        _send("error", {"ename": type(e).__name__, "evalue": str(e), "traceback": []})
        reply = {"status": "error", "line": None}
    finally:
        _task = None
        OUT.finish()
        ERR.finish()
    return json.dumps({**reply, "execution_count": count, "ms": round((time.monotonic() - start) * 1000)})


def cancel():
    global _stopped
    _stopped = True
    if _task is not None and not _task.done():
        _task.cancel()


def complete(code, pos):
    items = []
    with provisionalcompleter():
        for c in shell.Completer.completions(code, pos):
            items.append({"text": c.text, "start": c.start, "end": c.end, "type": c.type or "", "signature": c.signature or ""})
            if len(items) >= 100:
                break
    return json.dumps(items)
