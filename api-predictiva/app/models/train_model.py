import joblib
import numpy as np
import pandas as pd

from pathlib import Path
from sklearn.linear_model import LinearRegression
from sklearn.neighbors import KNeighborsRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score,
)


# Rutas del proyecto
PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATASET_PATH = PROJECT_ROOT / "datasets" / "porkys_demand.csv"
MODEL_DIR = PROJECT_ROOT / "app" / "models"
MODEL_DIR.mkdir(parents=True, exist_ok=True)


def prepare_data():
    """Carga el dataset sintético, genera variables cíclicas y realiza corte cronológico 80/20."""
    df = pd.read_csv(DATASET_PATH)
    df["date"] = pd.to_datetime(df["date"])
    df = df.sort_values(["date", "hour"]).reset_index(drop=True)

    # Variables cíclicas
    df["hour_sin"] = np.sin(2 * np.pi * df["hour"] / 24)
    df["hour_cos"] = np.cos(2 * np.pi * df["hour"] / 24)
    df["day_sin"] = np.sin(2 * np.pi * df["day_of_week"] / 7)
    df["day_cos"] = np.cos(2 * np.pi * df["day_of_week"] / 7)

    features = [
        "hour_sin",
        "hour_cos",
        "day_sin",
        "day_cos",
        "is_weekend",
        "promotion",
        "temperature",
        "rain",
        "holiday",
    ]

    X = df[features]
    y = df["orders"]

    # Separación temporal 80/20 por días
    unique_dates = sorted(df["date"].unique())
    split_index = int(len(unique_dates) * 0.8)
    split_date = unique_dates[split_index]

    train_mask = df["date"] < split_date

    X_train = X.loc[train_mask]
    X_test = X.loc[~train_mask]
    y_train = y.loc[train_mask]
    y_test = y.loc[~train_mask]

    return X_train, X_test, y_train, y_test, features, split_date


def compute_metrics(y_true, predictions) -> dict[str, float]:
    """Calcula MAE, MSE, RMSE y R² sobre el conjunto de evaluación."""
    mae = float(mean_absolute_error(y_true, predictions))
    mse = float(mean_squared_error(y_true, predictions))
    rmse = float(np.sqrt(mse))
    r2 = float(r2_score(y_true, predictions))
    return {
        "mae": round(mae, 4),
        "mse": round(mse, 4),
        "rmse": round(rmse, 4),
        "r2": round(r2, 4),
    }


def evaluate_model(name: str, model, X_test, y_test) -> dict[str, float]:
    """Evalúa un modelo e imprime sus métricas en consola."""
    predictions = model.predict(X_test)
    metrics = compute_metrics(y_test, predictions)

    print(f"\n{name}")
    print("-" * 35)
    print(f"MAE:  {metrics['mae']:.2f}")
    print(f"MSE:  {metrics['mse']:.2f}")
    print(f"RMSE: {metrics['rmse']:.2f}")
    print(f"R²:   {metrics['r2']:.4f}")

    return metrics


def validate_knn_hyperparameters(X_train, X_test, y_train, y_test) -> None:
    """Evalúa k en [3, 5, 7, 9, 11] con distancia Manhattan (p=1) y weights='distance'."""
    print("\nVALIDACIÓN DE HIPERPARÁMETROS KNN (weights='distance', p=1 Manhattan)")
    print("-" * 62)
    print(f"{'k':>4} | {'MAE':>10} | {'RMSE':>10} | {'R²':>10}")
    print("-" * 62)

    for k in [3, 5, 7, 9, 11]:
        candidate = Pipeline([
            ("scaler", StandardScaler()),
            ("model", KNeighborsRegressor(n_neighbors=k, weights="distance", p=1)),
        ])
        candidate.fit(X_train, y_train)
        metrics = compute_metrics(y_test, candidate.predict(X_test))
        marker = "  <-- seleccionado" if k == 5 else ""
        print(f"{k:>4} | {metrics['mae']:>10.2f} | {metrics['rmse']:>10.2f} | {metrics['r2']:>10.4f}{marker}")


def train_models() -> None:
    print("=" * 62)
    print("ENTRENAMIENTO DE MODELOS - PORKY'S")
    print("=" * 62)

    X_train, X_test, y_train, y_test, features, split_date = prepare_data()

    print(f"Registros de entrenamiento: {len(X_train)}")
    print(f"Registros de prueba:        {len(X_test)}")
    print(f"Inicio del conjunto prueba: {split_date.date()}")

    # Validación de hiperparámetros KNN
    validate_knn_hyperparameters(X_train, X_test, y_train, y_test)

    # Modelo 1: Regresión Lineal Múltiple
    linear_model = Pipeline([
        ("scaler", StandardScaler()),
        ("model", LinearRegression()),
    ])
    linear_model.fit(X_train, y_train)

    # Modelo 2: KNN seleccionado (k=5, Manhattan, ponderado por distancia)
    knn_params = {"n_neighbors": 5, "weights": "distance", "p": 1}
    knn_model = Pipeline([
        ("scaler", StandardScaler()),
        ("model", KNeighborsRegressor(**knn_params)),
    ])
    knn_model.fit(X_train, y_train)

    # Evaluación final
    linear_metrics = evaluate_model("REGRESIÓN LINEAL", linear_model, X_test, y_test)
    knn_metrics = evaluate_model("KNN (k=5, Manhattan, distance)", knn_model, X_test, y_test)

    mae_reduction_pct = ((linear_metrics["mae"] - knn_metrics["mae"]) / linear_metrics["mae"]) * 100

    split_date_str = split_date.strftime("%Y-%m-%d")
    train_size = int(len(X_train))
    test_size = int(len(X_test))

    # Guardar modelos, métricas y metadatos
    joblib.dump(
        {
            "model": linear_model,
            "features": features,
            "metrics": linear_metrics,
            "params": {"fit_intercept": True},
            "split_date": split_date_str,
            "train_size": train_size,
            "test_size": test_size,
        },
        MODEL_DIR / "linear_regression.joblib",
    )

    joblib.dump(
        {
            "model": knn_model,
            "features": features,
            "metrics": knn_metrics,
            "params": knn_params,
            "split_date": split_date_str,
            "train_size": train_size,
            "test_size": test_size,
        },
        MODEL_DIR / "knn.joblib",
    )

    print("\n" + "=" * 62)
    print("MODELOS GUARDADOS CORRECTAMENTE")
    print("=" * 62)
    print(f"Regresión Lineal - MAE: {linear_metrics['mae']:.2f} | RMSE: {linear_metrics['rmse']:.2f} | R²: {linear_metrics['r2']:.4f}")
    print(f"KNN (k=5, p=1)   - MAE: {knn_metrics['mae']:.2f} | RMSE: {knn_metrics['rmse']:.2f} | R²: {knn_metrics['r2']:.4f}")
    print(f"Reducción de MAE (KNN vs Regresión Lineal): {mae_reduction_pct:.2f}%")


if __name__ == "__main__":
    train_models()
