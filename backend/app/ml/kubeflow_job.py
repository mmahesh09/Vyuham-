"""The training step that runs in the customer's Kubeflow (app/ml/kubeflow.py sends this file in the pipeline).

It downloads the rows, trains with the same app/ml/predict.py Vyuham uses, keeps the model file in the customer's
artifact store, and sends back the scores and one prediction per row. Nothing else leaves the cluster.

Runs as: python job.py <job url> <config json> <where Kubeflow wants the model file>
"""

import io
import json
import os
import sys
import time
import urllib.error
import urllib.request


def send(method, url, body=None, kind="application/json"):
    if not url.startswith(("https://", "http://")):  # never file: or another scheme urlopen would follow
        raise SystemExit("The Vyuham address must start with https:// or http://.")
    for attempt in range(4):
        req = urllib.request.Request(url, data=body, method=method, headers={"Content-Type": kind, "User-Agent": "Vyuham-ML/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=300) as resp:  # nosec B310 - the scheme is checked above
                return resp.read()
        except urllib.error.HTTPError as e:
            if e.code < 500 or attempt == 3:  # a refusal won't change by asking again
                raise SystemExit(f"Vyuham answered {e.code}: {e.read(500).decode(errors='replace')}") from None
        except OSError:
            if attempt == 3:
                raise
        time.sleep(5 * 2**attempt)


def main(url, config, model_path):
    import joblib
    import pandas as pd

    from app.ml import predict as engine

    config = json.loads(config)
    df = pd.read_parquet(io.BytesIO(send("GET", f"{url}/rows")))
    print(f"Training on {len(df)} rows", flush=True)
    try:
        result = engine.train(df, config["target"], task=config["task"], inputs=config["inputs"], split_by=config["split_by"], max_rows=config["max_rows"])
    except engine.Refused as e:
        send("POST", f"{url}/result", json.dumps({"refused": str(e)}).encode())
        print(f"Refused: {e}")
        return
    os.makedirs(os.path.dirname(model_path) or ".", exist_ok=True)
    joblib.dump({"model": result.model, "profile": result.profile}, model_path)
    out = io.BytesIO()
    engine.predict_frame(result, df).to_parquet(out, index=False)
    send("PUT", f"{url}/predictions", out.getvalue(), "application/octet-stream")
    send("POST", f"{url}/result", json.dumps(result.to_dict()).encode())
    print("Done", json.dumps(result.metrics))


if __name__ == "__main__":
    main(*sys.argv[1:4])
