"""DuckDB SQL → DataFusion SQL, with sqlglot (docs/plans/engines-e0-spike.md).

There is no DataFusion dialect in sqlglot. Postgres is the closest; these rules close the gaps the spike found:
- every identifier quoted (DataFusion folds unquoted names to lower case; ours are mixed case)
- TRY_CAST kept (Postgres has none, so sqlglot would write CAST, which errors on bad values)
- strftime keeps its %-format: DataFusion's to_char takes chrono formats, not Postgres 'YYYY-MM'
- quarter(x) → date_part('quarter', x); approx_quantile → approx_percentile_cont;
  approx_distinct of a non-text value counts its text form (DataFusion has no float version)
- TRY_STRPTIME → vy_strptime and vy_num stay as calls to our UDFs (app/engines/datafusion_engine.py)
- `?` parameters become $1, $2, … in order
"""

from __future__ import annotations

from sqlglot import exp, parse
from sqlglot.dialects.postgres import Postgres


class DataFusion(Postgres):
    class Generator(Postgres.Generator):
        TRANSFORMS = {**Postgres.Generator.TRANSFORMS}
        for _node in (exp.TryCast, exp.TimeToStr, exp.Quarter, exp.ApproxDistinct, exp.ApproxQuantile, exp.StrToTime):
            TRANSFORMS.pop(_node, None)

        def trycast_sql(self, e: exp.TryCast) -> str:
            return f"TRY_CAST({self.sql(e, 'this')} AS {self.sql(e, 'to')})"

        def timetostr_sql(self, e: exp.TimeToStr) -> str:
            return f"to_char({self.sql(e, 'this')}, {self.sql(e, 'format')})"

        def quarter_sql(self, e: exp.Quarter) -> str:
            return f"date_part('quarter', {self.sql(e, 'this')})"

        def approxdistinct_sql(self, e: exp.ApproxDistinct) -> str:
            return f"approx_distinct(CAST({self.sql(e, 'this')} AS VARCHAR))"

        def approxquantile_sql(self, e: exp.ApproxQuantile) -> str:
            return f"approx_percentile_cont({self.sql(e, 'this')}, {self.sql(e, 'quantile')})"

        def strtotime_sql(self, e: exp.StrToTime) -> str:
            # TRY_STRPTIME: null when the text doesn't match, like DuckDB.
            return f"vy_strptime({self.sql(e, 'this')}, {self.sql(e, 'format')})"

        def placeholder_sql(self, e: exp.Placeholder) -> str:
            self._vy_param = getattr(self, "_vy_param", 0) + 1
            return f"${self._vy_param}"


def to_datafusion(sql: str) -> str:
    """One DuckDB statement as DataFusion SQL. Raises sqlglot errors when it can't be translated."""
    trees = [t for t in parse(sql, read="duckdb") if t is not None]
    if len(trees) != 1:
        raise ValueError("expected one statement")

    def rename(node: exp.Expression) -> exp.Expression:
        # sqlglot doesn't model TRY_STRPTIME; it arrives as an unknown function.
        if isinstance(node, exp.Anonymous) and node.name.upper() == "TRY_STRPTIME":
            return exp.Anonymous(this="vy_strptime", expressions=node.expressions)
        return node

    return trees[0].transform(rename).sql(dialect=DataFusion, identify=True)
