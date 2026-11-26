import sys
from pathlib import Path

# Permitir ejecución directa (python app/models/evaluate_and_plot.py) o como módulo (-m app.models.evaluate_and_plot)
API_ROOT = Path(__file__).resolve().parents[2]
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

import joblib
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.neighbors import KNeighborsRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from app.models.train_model import DATASET_PATH, MODEL_DIR, prepare_data


def compute_metrics(y_true, y_pred) -> dict[str, float]:
    """Calcula MAE, MSE, RMSE y R² para un modelo de regresión."""
    mae = float(mean_absolute_error(y_true, y_pred))
    mse = float(mean_squared_error(y_true, y_pred))
    rmse = float(np.sqrt(mse))
    r2 = float(r2_score(y_true, y_pred))
    return {"MAE": mae, "MSE": mse, "RMSE": rmse, "R2": r2}


def plot_scatter(y_true, y_pred, title: str, color: str, metrics: dict[str, float], output_path: Path) -> None:
    """Genera un gráfico de dispersión Real vs. Predicho con la línea ideal y=x."""
    plt.figure(figsize=(7.5, 5.5))
    plt.scatter(y_true, y_pred, alpha=0.35, color=color, edgecolors="none", label="Predicciones (prueba)")

    max_val = max(float(np.max(y_true)), float(np.max(y_pred)))
    plt.plot([0, max_val], [0, max_val], "k--", lw=1.5, label="Predicción perfecta (y = x)")

    subtitle = f"MAE: {metrics['MAE']:.2f} | MSE: {metrics['MSE']:.2f} | RMSE: {metrics['RMSE']:.2f} | R²: {metrics['R2']:.4f}"
    plt.title(f"{title}\n{subtitle}", fontsize=11, fontweight="bold", pad=12)
    plt.xlabel("Pedidos reales (dataset de prueba)")
    plt.ylabel("Pedidos predichos por el modelo")
    plt.legend()
    plt.grid(True, linestyle=":", alpha=0.5)
    plt.tight_layout()
    plt.savefig(output_path, dpi=150)
    plt.close()


def plot_24h_comparison(df_test: pd.DataFrame, y_pred_lr, y_pred_knn, knn_label: str, output_path: Path) -> None:
    """Grafica un día completo (24 horas) comparando Real vs. Regresión Lineal vs. KNN."""
    sample_date = df_test["date"].iloc[0]
    mask = df_test["date"] == sample_date
    day_df = df_test.loc[mask]
    hours = day_df["hour"].values
    real_orders = day_df["orders"].values
    lr_orders = np.maximum(0, y_pred_lr[mask.values])
    knn_orders = np.maximum(0, y_pred_knn[mask.values])

    plt.figure(figsize=(10, 5))
    plt.plot(hours, real_orders, "o-", color="#2b2d42", lw=2, label="Demanda real (histórico)")
    plt.plot(hours, lr_orders, "s--", color="#d97706", lw=1.8, label="Regresión Lineal")
    plt.plot(hours, knn_orders, "^-", color="#9e2528", lw=2.2, label=knn_label)

    plt.title(f"Comparación horaria en un día de prueba ({sample_date.strftime('%Y-%m-%d')})", fontsize=12, fontweight="bold")
    plt.xlabel("Hora del día (0 a 23 hrs)")
    plt.ylabel("Cantidad de pedidos por hora")
    plt.xticks(range(0, 24))
    plt.legend()
    plt.grid(True, linestyle=":", alpha=0.6)
    plt.tight_layout()
    plt.savefig(output_path, dpi=150)
    plt.close()


def plot_k_search(X_train, X_test, y_train, y_test, selected_k: int, p_val: int, weights: str, output_path: Path) -> None:
    """Grafica el MAE en prueba para k = [1, 3, 5, 7, 9, 11, 15] marcando el k seleccionado."""
    k_values = [1, 3, 5, 7, 9, 11, 15]
    maes = []
    for k in k_values:
        pipe = Pipeline([
            ("scaler", StandardScaler()),
            ("model", KNeighborsRegressor(n_neighbors=k, weights=weights, p=p_val)),
        ])
        pipe.fit(X_train, y_train)
        maes.append(float(mean_absolute_error(y_test, pipe.predict(X_test))))

    plt.figure(figsize=(8.5, 5))
    plt.plot(k_values, maes, "o-", color="#9e2528", lw=2, markersize=7, label="MAE en prueba")

    if selected_k in k_values:
        idx = k_values.index(selected_k)
        plt.scatter([selected_k], [maes[idx]], color="#d97706", s=160, zorder=5, edgecolors="#2b2d42", linewidths=1.5, label=f"Seleccionado (k={selected_k}, MAE={maes[idx]:.2f})")
        plt.annotate(
            f"k={selected_k}\nMAE={maes[idx]:.2f}",
            xy=(selected_k, maes[idx]),
            xytext=(selected_k + 0.6, maes[idx] + 0.18),
            arrowprops=dict(arrowstyle="->", color="#2b2d42"),
            fontsize=9.5,
            fontweight="bold",
            color="#2b2d42",
        )

    dist_name = "Manhattan" if p_val == 1 else "Euclidiana"
    plt.title(f"Búsqueda de hiperparámetro k en KNN ({dist_name}, weights='{weights}')", fontsize=11.5, fontweight="bold")
    plt.xlabel("Número de vecinos (k)")
    plt.ylabel("MAE en conjunto de prueba (pedidos/hora)")
    plt.xticks(k_values)
    plt.legend()
    plt.grid(True, linestyle=":", alpha=0.6)
    plt.tight_layout()
    plt.savefig(output_path, dpi=150)
    plt.close()


def main() -> None:
    X_train, X_test, y_train, y_test, _, split_date = prepare_data()

    lr_bundle = joblib.load(MODEL_DIR / "linear_regression.joblib")
    knn_bundle = joblib.load(MODEL_DIR / "knn.joblib")

    lr_model = lr_bundle["model"]
    knn_model = knn_bundle["model"]
    knn_params = knn_bundle.get("params", {})
    n_neighbors = int(knn_params.get("n_neighbors", 5))
    p_val = int(knn_params.get("p", 1))
    weights = str(knn_params.get("weights", "distance"))
    dist_name = "Manhattan" if p_val == 1 else f"p={p_val}"
    knn_label = f"KNN (k={n_neighbors}, {dist_name})"

    pred_lr = lr_model.predict(X_test)
    pred_knn = knn_model.predict(X_test)

    m_lr = compute_metrics(y_test, pred_lr)
    m_knn = compute_metrics(y_test, pred_knn)

    print("=" * 58)
    print("EVALUACIÓN LOCAL EN CONSOLA (SIN API)")
    print("=" * 58)
    print(f"Registros entrenamiento: {len(X_train)} | Registros prueba: {len(X_test)}")
    print(f"Fecha de corte prueba:   {split_date.date()}\n")

    print(f"{'Métrica':<10} | {'Regresión Lineal':>18} | {knn_label:>20}")
    print("-" * 58)
    for key in ["MAE", "MSE", "RMSE", "R2"]:
        fmt = ".4f" if key == "R2" else ".2f"
        print(f"{key:<10} | {m_lr[key]:>18{fmt}} | {m_knn[key]:>20{fmt}}")

    out_dir = DATASET_PATH.parent
    plot_scatter(y_test.values, pred_lr, "Regresión Lineal: Real vs. Predicho", "#d97706", m_lr, out_dir / "grafico_regresion_lineal.png")
    plot_scatter(y_test.values, pred_knn, f"{knn_label}: Real vs. Predicho", "#9e2528", m_knn, out_dir / "grafico_knn.png")

    df = pd.read_csv(DATASET_PATH)
    df["date"] = pd.to_datetime(df["date"])
    df = df.sort_values(["date", "hour"]).reset_index(drop=True)
    df_test = df.loc[df["date"] >= split_date].reset_index(drop=True)
    plot_24h_comparison(df_test, pred_lr, pred_knn, knn_label, out_dir / "comparacion_horaria_modelos.png")
    plot_k_search(X_train, X_test, y_train, y_test, n_neighbors, p_val, weights, out_dir / "grafico_busqueda_k.png")

    print("\nGráficos generados en api-predictiva/datasets/:")
    print("  1. grafico_regresion_lineal.png")
    print("  2. grafico_knn.png")
    print("  3. comparacion_horaria_modelos.png")
    print("  4. grafico_busqueda_k.png")


if __name__ == "__main__":
    main()
