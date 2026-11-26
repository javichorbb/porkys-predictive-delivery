# Porky's – Sistema Predictivo de Pedidos y Gestión de Demanda

![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-KNN_%26_Linear-F7931E?style=for-the-badge&logo=scikitlearn&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Supabase-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-18.3-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5.4-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)

## Descripción

**Porky's** es una plataforma web full-stack diseñada para digitalizar la gestión operativa de pedidos de delivery en una pollería y parrillas, integrando un módulo predictivo de **Machine Learning** para estimar la demanda horaria, infraestructura en la nube con **Supabase** y controles de **Ciberseguridad** basados en autenticación real y políticas **Row Level Security (RLS)**.

> **Nota académica:** El módulo predictivo utiliza un conjunto de datos **sintético** (`4,320` observaciones horarias) con fines académicos; no emplea datos históricos reales de una empresa.

---

## Características Principales

### Panel Operativo y Gestión de Pedidos
- Resumen diario en tiempo real con métricas de pedidos recibidos, pendientes, en preparación y en camino.
- Gráfica de pedidos de los últimos 7 días sincronizada en zona horaria **UTC-5 (`America/Lima`)** y distribución por estado.
- Registro transaccional de pedidos mediante carrito de compras e invocación RPC atómica (`registrar_pedido`) en PostgreSQL.
- Exportación manual de respaldo operativo en formato **JSON** (`Exportar respaldo (JSON)`) con pedidos y predicciones desde Supabase.

### Predicción de Demanda (Machine Learning)
- Pronóstico horario a **24 horas** (hasta 48h en API) respetando el horario comercial de Porky's (**12:00 p.m. a 12:00 a.m.**).
- Comparación en vivo de **KNN (`k=5`, distancia Manhattan, `weights="distance"`)** frente a **Regresión Lineal Múltiple**.
- Gráficas interactivas (líneas comparativas y barras horarias) con tooltips al pasar el cursor, actualización automática ante cambios en fecha, hora, temperatura, promoción, lluvia o feriado, y alertas operativas dinámicas.
- Persistencia automática del historial de predicciones en Supabase (`guardar_predicciones`).

### Seguridad y Control de Acceso
- Autenticación real mediante **Supabase Auth** (`signInWithPassword`, `getSession`, `signOut`) y protección de rutas internas hacia `/login`.
- Control de acceso basado en roles (**RBAC**: `admin`, `empleado`, `repartidor`, `cliente`) con verificación de cuenta activa en `public.users`.
- Políticas estrictas de **Row Level Security (RLS)** en [`supabase_security_rls.sql`](supabase_security_rls.sql) restringiendo el acceso directo a usuarios autenticados (`auth.role() = 'authenticated'`).

---

## Stack Tecnológico

| Capa | Tecnología | Propósito |
| :--- | :--- | :--- |
| **Backend ML & API** | Python + FastAPI + Uvicorn | API REST predictiva y cálculo de pronósticos horarios |
| **Machine Learning** | Scikit-learn + Pandas + NumPy + Joblib | Ingeniería cíclica, validación de `k`, entrenamiento y serialización |
| **Visualización Consola** | Matplotlib | Gráficas comparativas de dispersión, curvas 24h y búsqueda de `k` |
| **Base de Datos Cloud** | PostgreSQL (Supabase) + RPC | Modelo relacional, transacciones atómicas y respaldos en la nube |
| **Seguridad** | Supabase Auth + RLS | Autenticación, sesiones JWT, control de roles y políticas por fila |
| **Frontend** | React 18 + TypeScript + Lucide | Interfaz operativa responsiva para pedidos, demanda y entregas |
| **Estilos & Build** | Tailwind CSS + Vite | Sistema de diseño corporativo y empaquetado optimizado |

---

## Arquitectura y Estructura del Proyecto

```text
.
├── api-predictiva/
│   ├── app/
│   │   ├── data/
│   │   │   ├── generate_dataset.py    # Generador del dataset sintético (180 días x 24h)
│   │   │   └── analyze_dataset.py     # Análisis exploratorio y gráficas base
│   │   ├── models/
│   │   │   ├── train_model.py         # Entrenamiento consola (Regresión Lineal y KNN)
│   │   │   └── evaluate_and_plot.py   # Evaluación local sin API y 4 gráficas PNG
│   │   └── main.py                    # API FastAPI (/health, /model-info, /predict, /forecast)
│   ├── datasets/
│   │   └── porkys_demand.csv          # 4,320 registros horarios sintéticos
│   └── requirements.txt
├── public/
│   └── polleria-hero.jpg              # Imagen editorial del portal de acceso
├── src/
│   ├── lib/
│   │   └── supabase.ts                # Cliente Supabase configurado por variables de entorno
│   ├── App.tsx                        # Login, Inicio, Pedidos, Demanda y Entregas
│   ├── index.css                      # Design System corporativo de Porky's
│   └── main.tsx
├── supabase/
│   └── migrations/
│       ├── 20261115010000_create_porkys_data_model.sql       # Tablas, índices y RLS base
│       └── 20261115020000_porkys_mvp_functions_and_seed.sql  # Seed y funciones RPC
├── supabase_security_rls.sql          # Políticas RLS estrictas solo para autenticados
├── .env.example
├── package.json
└── .gitignore
```

---

## Modelo de Datos

El esquema definido en [`supabase/migrations/`](supabase/migrations/20261115010000_create_porkys_data_model.sql) contempla las siguientes entidades:

- `users`: Perfiles de acceso vinculados a `auth.users` con rol (`admin`, `empleado`, `repartidor`, `cliente`) y estado `activo`.
- `cliente`: Datos de contacto y dirección de los clientes de delivery.
- `repartidor`: Personal encargado de entregas y su disponibilidad.
- `producto`: Catálogo de platos, acompañamientos y bebidas con precio y disponibilidad.
- `pedido` y `detalle_pedido`: Cabecera y líneas de cada pedido registrado mediante `registrar_pedido(...)`.
- `ejecucion_prediccion` y `prediccion_demanda`: Historial de ejecuciones y pronósticos horarios guardados mediante `guardar_predicciones(...)`.
- `dato_demanda`: Tabla reservada para consolidar demanda histórica real en futuras versiones en producción.

---

## Módulos de la API

Una vez levantado el backend en `http://127.0.0.1:8000`, la documentación interactiva (Swagger UI) está disponible en `/docs`:

- `GET /` — Verificación general de la API.
- `GET /health` — Estado del servicio y confirmación de carga de los modelos `.joblib`.
- `GET /model-info` — Parámetros y métricas reales (`MAE`, `MSE`, `RMSE`, `R²`) leídas desde los archivos `.joblib`.
- `POST /predict` — Predicción puntual para una fecha y hora específica.
- `POST /forecast` — Pronóstico de hasta 48 horas con resumen (`demand_level`, `peak_hour`, `peak_demand`), variables usadas y alertas operativas.

---

## Entrenamiento y Evaluación en Consola (Machine Learning)

El dataset [`porkys_demand.csv`](api-predictiva/datasets/porkys_demand.csv) cuenta con **4,320 registros** (división cronológica 80/20: **3,456** entrenamiento y **864** prueba desde `2026-09-22`). Las 9 variables predictoras (`X`) incluyen codificación cíclica de hora y día (`hour_sin`, `hour_cos`, `day_sin`, `day_cos`), `is_weekend`, `promotion`, `temperature`, `rain` y `holiday`, para estimar `orders` (`y`).

### 1. Ejecutar entrenamiento y búsqueda de hiperparámetros en consola
```powershell
cd api-predictiva
.\.venv\Scripts\Activate.ps1
python -m app.models.train_model
```

Imprime en consola la tabla de validación para `k` en `[3, 5, 7, 9, 11]` (`weights="distance"`, distancia Manhattan `p=1`), entrena ambos modelos y serializa `linear_regression.joblib` y `knn.joblib`:

| Modelo | MAE | MSE | RMSE | R² |
| :--- | :---: | :---: | :---: | :---: |
| **Regresión Lineal Múltiple** | `6.29` | `64.55` | `8.03` | `0.5822` |
| **KNN (`k=5`, Manhattan, `distance`)** | **`2.50`** | **`18.54`** | **`4.31`** | **`0.8800`** |

> **Resultado:** KNN reduce el error absoluto medio (**MAE**) en **60.35%** respecto a la Regresión Lineal.

### 2. Generar gráficas comparativas localmente (sin API)
```powershell
python app/models/evaluate_and_plot.py
```

Genera 4 gráficos en `api-predictiva/datasets/`:
- `grafico_regresion_lineal.png` — Dispersión Real vs. Predicho de Regresión Lineal.
- `grafico_knn.png` — Dispersión Real vs. Predicho de KNN (`k=5`, Manhattan).
- `comparacion_horaria_modelos.png` — Curva comparativa de 24 horas en un día de prueba.
- `grafico_busqueda_k.png` — Curva de MAE según el valor de `k` (`1, 3, 5, 7, 9, 11, 15`).

---

## Instalación y Desarrollo Local

### Requisitos previos
- Python 3.11 o superior
- Node.js 18 o superior y `npm`
- Proyecto en [Supabase](https://supabase.com)

### 1. Configurar Base de Datos en Supabase
1. En **Supabase → SQL Editor**, ejecuta en orden:
   - `supabase/migrations/20261115010000_create_porkys_data_model.sql`
   - `supabase/migrations/20261115020000_porkys_mvp_functions_and_seed.sql`
   - `supabase_security_rls.sql`
2. En **Authentication → Users**, crea un usuario con **Auto Confirm User** activado y regístralo en `public.users`.

### 2. Configurar y ejecutar el Backend (FastAPI)

```powershell
cd api-predictiva
python -m venv .venv

# En Windows (PowerShell):
.\.venv\Scripts\Activate.ps1
# En Linux / macOS:
# source .venv/bin/activate

pip install fastapi uvicorn pandas numpy scikit-learn joblib pydantic matplotlib
python -m app.models.train_model
python -m uvicorn app.main:app --reload --port 8000
```

La API quedará disponible en `http://127.0.0.1:8000`.

### 3. Configurar y ejecutar el Frontend (React + Vite)

En otra terminal desde la raíz del proyecto:

```powershell
cp .env.example .env
npm install
npm run dev
```

El frontend quedará disponible en `http://localhost:5173`. Para verificar tipos y compilación de producción:

```powershell
npm run typecheck
npm run build
```

---

## Variables de Entorno

### Frontend (`.env` en la raíz)

| Variable | Descripción | Ejemplo |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | URL raíz de tu proyecto en Supabase | `https://tu-proyecto.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Clave pública `anon` de Supabase | `eyJhbGciOiJIUzI1NiIs...` |
| `VITE_PREDICTION_API_URL` | URL base de la API predictiva FastAPI | `http://127.0.0.1:8000` |
