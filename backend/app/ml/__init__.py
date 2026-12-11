"""Machine learning: experiments, training, model registry, deployment and monitoring.

Training and inference run on the `ml` Celery queue (tasks named vyuham.ml.*), never in the API process.
Tracking and the registry are the customer's MLflow. Data is read through governance.connect_as so masking applies.
Roadmap Phase 3."""
