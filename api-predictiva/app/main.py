from datetime import date, datetime, timedelta
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parents[1]
MODEL_DIR = BASE_DIR / "app" / "models"

app = FastAPI(
    title="Porky's Predictive API",
    description="API académica para estimar la demanda horaria de Porky's usando Regresión Lineal y KNN sobre datos sintéticos.",
    version="1.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[],
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

linear_model = None
knn_model = None
FEATURES: list[str] = []
linear_metrics: dict[str, float] = {}
knn_metrics: dict[str, float] = {}
knn_params: dict[str, object] = {}
dataset_meta: dict[str, object] = {}
model_error: str | None = None


def load_models() -> None:
    global linear_model, knn_model, FEATURES, linear_metrics, knn_metrics, knn_params, dataset_meta, model_error
    try:
        linear_path = MODEL_DIR / "linear_regression.joblib"
        knn_path = MODEL_DIR / "knn.joblib"
        if not linear_path.exists() or not knn_path.exists():
            raise FileNotFoundError("No se encontraron los modelos. Ejecuta: python -m app.models.train_model")
        linear_data = joblib.load(linear_path)
        knn_data = joblib.load(knn_path)
        linear_model = linear_data["model"]
        knn_model = knn_data["model"]
        FEATURES = knn_data["features"]
        linear_metrics = linear_data.get("metrics", {})
        knn_metrics = knn_data.get("metrics", {})
        knn_params = knn_data.get("params", {})
        dataset_meta = {
            "split_date": knn_data.get("split_date"),
            "train_size": knn_data.get("train_size"),
            "test_size": knn_data.get("test_size"),
        }
        model_error = None
    except Exception as exc:  # surfaced through /health rather than crashing imports
        model_error = str(exc)


load_models()


class PredictionRequest(BaseModel):
    date: date
    hour: int = Field(ge=0, le=23)
    promotion: bool = False
    temperature: float = Field(default=22.0, ge=-10, le=50)
    rain: bool = False
    holiday: bool = False


class ForecastRequest(BaseModel):
    start_date: date = Field(default_factory=date.today)
    start_hour: int = Field(default=0, ge=0, le=23)
    horizon: int = Field(default=24, ge=1, le=48)
    promotion: bool = False
    temperature: float = Field(default=22.0, ge=-10, le=50)
    rain: bool = False
    holiday: bool = False


def ensure_models() -> None:
    if linear_model is None or knn_model is None:
        raise HTTPException(status_code=503, detail=f"Modelos no disponibles: {model_error or 'error desconocido'}")


def prepare_features(data: PredictionRequest) -> pd.DataFrame:
    weekday = data.date.weekday()
    values = {
        "hour_sin": np.sin(2 * np.pi * data.hour / 24),
        "hour_cos": np.cos(2 * np.pi * data.hour / 24),
        "day_sin": np.sin(2 * np.pi * weekday / 7),
        "day_cos": np.cos(2 * np.pi * weekday / 7),
        "is_weekend": int(weekday >= 5),
        "promotion": int(data.promotion),
        "temperature": data.temperature,
        "rain": int(data.rain),
        "holiday": int(data.holiday),
    }
    return pd.DataFrame([[values[name] for name in FEATURES]], columns=FEATURES)


def is_open_hour(hour: int) -> bool:
    """Horario operativo de Porky's: abierto de 12:00 p.m. a 12:00 a.m. (horas 12 a 23)."""
    return 12 <= hour <= 23


def predict_one(data: PredictionRequest) -> dict:
    ensure_models()
    if not is_open_hour(data.hour):
        return {
            "date": data.date.isoformat(),
            "hour": data.hour,
            "linear_regression": 0.0,
            "knn": 0.0,
            "recommended": 0.0,
        }
    features = prepare_features(data)
    linear = max(0.0, float(linear_model.predict(features)[0]))
    knn = max(0.0, float(knn_model.predict(features)[0]))
    return {
        "date": data.date.isoformat(),
        "hour": data.hour,
        "linear_regression": round(linear, 2),
        "knn": round(knn, 2),
        "recommended": round(knn, 2),
    }


def build_alerts(peak_hour: int, peak_demand: float, data: ForecastRequest) -> list[dict[str, str]]:
    """Genera alertas y recomendaciones operativas según el pronóstico real."""
    alerts: list[dict[str, str]] = [
        {
            "type": "warning",
            "message": f"Alta demanda esperada alrededor de las {peak_hour:02d}:00 ({round(peak_demand)} pedidos/hora).",
        }
    ]
    if peak_demand >= 20:
        prep_hour = (peak_hour - 1) % 24
        alerts.append({
            "type": "info",
            "message": f"Aumentar preparación previa de pollo a la brasa, papas y bebidas antes de las {prep_hour:02d}:00.",
        })
    if peak_demand >= 20 or data.rain:
        alerts.append({
            "type": "success",
            "message": "Reforzar disponibilidad de repartidores para el turno pico.",
        })
    if data.promotion:
        alerts.append({
            "type": "info",
            "message": "Promoción activa considerada en el pronóstico (+demanda esperada).",
        })
    return alerts


@app.get("/")
def root():
    return {"message": "Porky's Predictive API", "status": "running", "docs": "/docs"}


@app.get("/health")
def health_check():
    return {
        "status": "healthy" if model_error is None else "degraded",
        "service": "machine-learning-api",
        "models_loaded": model_error is None,
        "model_error": model_error,
    }


@app.get("/model-info")
def model_info():
    ensure_models()
    return {
        "models": ["Regresión lineal", "KNN"],
        "recommended_model": "KNN",
        "knn_neighbors": knn_params.get("n_neighbors"),
        "knn_weights": knn_params.get("weights"),
        "knn_p": knn_params.get("p"),
        "knn_distance": "Manhattan" if knn_params.get("p") == 1 else "Euclidiana",
        "dataset": "Sintético académico: 180 días, 4320 registros horarios",
        "split_info": dataset_meta,
        "metrics_test": {
            "linear_regression": linear_metrics,
            "knn": knn_metrics,
        },
    }


@app.post("/predict")
def predict(data: PredictionRequest):
    try:
        return predict_one(data)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Error al generar predicción: {exc}") from exc


@app.post("/forecast")
def forecast(data: ForecastRequest):
    try:
        ensure_models()
        start = datetime.combine(data.start_date, datetime.min.time()).replace(hour=data.start_hour)
        predictions = []
        for offset in range(data.horizon):
            moment = start + timedelta(hours=offset)
            item = PredictionRequest(
                date=moment.date(),
                hour=moment.hour,
                promotion=data.promotion,
                temperature=data.temperature,
                rain=data.rain,
                holiday=data.holiday,
            )
            predictions.append(predict_one(item))

        peak_point = max(predictions, key=lambda p: p["knn"])
        peak_hour = int(peak_point["hour"])
        peak_demand = float(peak_point["knn"])
        demand_level = "Alta" if peak_demand >= 25 else ("Media" if peak_demand >= 15 else "Baja")

        return {
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "horizon": data.horizon,
            "recommended_model": "knn",
            "data_notice": "Estimaciones académicas basadas en un conjunto de datos sintético; no representan datos reales del negocio.",
            "variables_used": {
                "start_date": data.start_date.isoformat(),
                "start_hour": data.start_hour,
                "promotion": data.promotion,
                "temperature": data.temperature,
                "rain": data.rain,
                "holiday": data.holiday,
            },
            "predictions": predictions,
            "summary": {
                "total_knn": round(sum(p["knn"] for p in predictions), 2),
                "total_linear_regression": round(sum(p["linear_regression"] for p in predictions), 2),
                "peak_hour": peak_hour,
                "peak_demand": round(peak_demand, 2),
                "demand_level": demand_level,
            },
            "alerts": build_alerts(peak_hour, peak_demand, data),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Error al generar pronóstico: {exc}") from exc
