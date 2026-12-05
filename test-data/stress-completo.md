# Informe técnico integral: Plataforma Orión 3.0 :rocket:

| Campo | Valor |
| :--- | :--- |
| **Proyecto** | Orión — motor de visualización documental distribuido |
| **Versión del documento** | 3.0.0-rc.2 |
| **Fecha** | 5 de diciembre de 2026 |
| **Autoría** | Equipo de Arquitectura y Rendimiento |
| **Estado** | ==Candidato a publicación== |
| **Clasificación** | Interno · Uso técnico |
| **Palabras clave** | Mermaid, Chart.js, KaTeX, GFM, rendimiento, WebView2 |

> [!NOTE]
> Este documento es una **prueba de estrés** del Visor Markdown: combina encabezados profundos, alertas, diagramas, gráficos, fórmulas, código, tablas, tareas, definiciones y notas al pie en un único archivo[^estres].

> [!TIP]
> Usa el **índice** lateral para saltar entre secciones: la jerarquía llega hasta el nivel H4 y cada encabezado tiene su ancla propia.

> [!IMPORTANT]
> Los gráficos y diagramas se cargan **bajo demanda**. La primera vez que aparecen, el plugin descarga su módulo desde `chunks/` y después lo reutiliza de la caché inmutable.

> [!WARNING]
> Cambiar de tema obliga a redibujar los tres diagramas Mermaid y los tres gráficos. Comprueba que no quedan instancias antiguas ni colores ilegibles.

> [!CAUTION]
> No edites los bloques `chart` a mano sin validar el JSON: una coma de más mostrará el aviso *«No se pudo dibujar el gráfico»* en lugar del lienzo.

---

## 1. Visión general

Orión procesa documentos heterogéneos (PDF, DOCX, XLSX, PPTX, Markdown y código) mediante **plugins aislados** que se comunican con un host nativo. El objetivo de la versión 3.0 es reducir la latencia de apertura por debajo de los 250 ms en el percentil 95 y mantener una tasa de errores inferior al 0,1 %.

### 1.1 Alcance

#### 1.1.1 Incluido

- Renderizado progresivo de documentos con más de 500 páginas.
- Pre-calentamiento de módulos en periodos de inactividad.
- Caché de bytecode persistente entre arranques.

#### 1.1.2 Excluido

- Sincronización en la nube y edición colaborativa en tiempo real.
- Reproducción de vídeo embebido en presentaciones.

### 1.2 Glosario

Plugin
: Paquete `.uvplugin` (ZIP) con un `manifest.json`, un módulo ES y sus estilos.
: Se instala en caliente sin reiniciar la aplicación.

Chunk
: Fragmento de JavaScript con hash de contenido en su nombre, servido como recurso inmutable.

Pre-calentamiento
: Importación anticipada de un plugin durante `requestIdleCallback`, sin montar la pestaña.

Latencia P95
: Valor por debajo del cual se encuentra el 95 % de las mediciones de apertura.

---

## 2. Arquitectura

### 2.1 Topología de componentes

El siguiente diagrama muestra el flujo desde la interfaz hasta el almacenamiento, agrupado por capas:

```mermaid
flowchart LR
  subgraph UI["Capa de interfaz"]
    direction TB
    A[Barra de pestañas] --> B{Pestaña en espera}
    B -->|hover| C[Precarga de bytes]
    B -->|clic| D[Montaje del plugin]
  end
  subgraph CORE["Núcleo del host"]
    direction TB
    E[(Registro de plugins)]
    F[Protocolo uvplugin]
    G[Guardado atómico]
  end
  subgraph STORE["Almacenamiento"]
    direction TB
    H[(Caché HTTP inmutable)]
    I[(CodeCache V8)]
    J[(Disco del usuario)]
  end
  C --> F
  D --> E
  D --> F
  F --> H
  H --> I
  G --> J
  classDef ui fill:#dbeafe,stroke:#2563eb,stroke-width:2px,color:#1e3a8a
  classDef core fill:#ede9fe,stroke:#7c3aed,stroke-width:2px,color:#4c1d95
  classDef store fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
  class A,B,C,D ui
  class E,F,G core
  class H,I,J store
  linkStyle 0 stroke:#2563eb,stroke-width:2px
```

### 2.2 Secuencia de apertura

#### 2.2.1 Camino feliz y errores

```mermaid
sequenceDiagram
  autonumber
  actor U as Usuario
  participant T as Pestaña
  participant L as Cargador
  participant H as Host nativo
  participant P as Plugin
  U->>T: Clic en la pestaña
  T->>L: instantiate(plugin)
  par Descarga en paralelo
    L->>H: GET viewer.css?v=1.1.0
  and
    L->>H: GET viewer.js?v=1.1.0
  end
  H-->>L: 200 OK (immutable)
  alt Módulo ya precargado
    L-->>T: Fábrica en caché
  else Primera carga
    L->>H: GET chunks/chunk-A1B2.js
    H-->>L: 200 OK
  end
  loop Cada bloque diferido
    P->>H: import(chunk)
    H-->>P: Módulo listo
  end
  alt Archivo legible
    T->>P: createPlugin(contenedor, host)
    P-->>U: Documento visible
  else Error de lectura
    T-->>U: Aviso con opción de reintentar
  end
  Note over U,P: Objetivo P95 por debajo de 250 ms
```

### 2.3 Ciclo de vida de una pestaña

```mermaid
stateDiagram-v2
  [*] --> EnEspera
  EnEspera --> Precargada: idle o hover
  EnEspera --> Cargando: clic
  Precargada --> Cargando: clic
  state Cargando {
    [*] --> LeyendoBytes
    LeyendoBytes --> ImportandoModulo
    ImportandoModulo --> Montando
    Montando --> [*]
  }
  Cargando --> Lista: éxito
  Cargando --> Error: fallo
  Error --> Cargando: reintentar
  Lista --> Editando: cambios
  Editando --> Lista: guardar
  Lista --> [*]: cerrar
  Error --> [*]: cerrar
```

---

## 3. Métricas de rendimiento

### 3.1 Latencia por formato

El gráfico de barras agrupadas compara la apertura en frío antes y después de la optimización:

```chart
{
  "type": "bar",
  "data": {
    "labels": ["PDF", "Markdown", "Word", "Excel", "Código", "PowerPoint"],
    "datasets": [
      { "label": "v2.4 (ms)", "data": [410, 472, 388, 520, 166, 240], "backgroundColor": "#94a3b8" },
      { "label": "v3.0 en frío (ms)", "data": [180, 148, 236, 210, 65, 120], "backgroundColor": "#3b82f6" },
      { "label": "v3.0 precalentado (ms)", "data": [131, 120, 140, 160, 48, 30], "backgroundColor": "#10b981" }
    ]
  },
  "options": {
    "plugins": { "title": { "display": true, "text": "Tiempo de apertura por formato" }, "legend": { "position": "bottom" } },
    "scales": { "y": { "beginAtZero": true, "title": { "display": true, "text": "milisegundos" } } }
  }
}
```

### 3.2 Evolución semanal

```chart
{
  "type": "line",
  "data": {
    "labels": ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"],
    "datasets": [
      { "label": "P50 (ms)", "data": [210, 198, 176, 160, 142, 128, 121, 118], "borderColor": "#2563eb", "backgroundColor": "#2563eb33", "fill": true, "tension": 0.35 },
      { "label": "P95 (ms)", "data": [520, 488, 430, 390, 330, 290, 262, 241], "borderColor": "#f59e0b", "backgroundColor": "#f59e0b", "tension": 0.35 },
      { "label": "P99 (ms)", "data": [890, 840, 760, 650, 560, 470, 420, 395], "borderColor": "#ef4444", "backgroundColor": "#ef4444", "borderDash": [6, 4], "tension": 0.35 }
    ]
  },
  "options": {
    "plugins": { "title": { "display": true, "text": "Percentiles de latencia por semana" } },
    "scales": { "y": { "title": { "display": true, "text": "ms" } } }
  }
}
```

### 3.3 Reparto del tiempo y perfil de calidad

```chart
{
  "type": "doughnut",
  "data": {
    "labels": ["Lectura de bytes", "Importación del módulo", "Análisis del documento", "Primer pintado", "Otros"],
    "datasets": [
      { "label": "Tiempo (%)", "data": [18, 27, 31, 19, 5], "backgroundColor": ["#3b82f6", "#8b5cf6", "#ec4899", "#f59e0b", "#94a3b8"] }
    ]
  },
  "options": {
    "cutout": "58%",
    "plugins": { "title": { "display": true, "text": "Reparto del tiempo de apertura" }, "legend": { "position": "right" } }
  }
}
```

```chart
{
  "type": "radar",
  "data": {
    "labels": ["Velocidad", "Fidelidad", "Accesibilidad", "Memoria", "Estabilidad", "Seguridad"],
    "datasets": [
      { "label": "v2.4", "data": [55, 78, 70, 60, 82, 85], "borderColor": "#94a3b8", "backgroundColor": "#94a3b833" },
      { "label": "v3.0", "data": [92, 88, 84, 79, 93, 96], "borderColor": "#10b981", "backgroundColor": "#10b98133" }
    ]
  },
  "options": {
    "plugins": { "title": { "display": true, "text": "Perfil de calidad (0-100)" } },
    "scales": { "r": { "min": 0, "max": 100, "ticks": { "stepSize": 20 } } }
  }
}
```

---

## 4. Fundamentos matemáticos

### 4.1 Modelo de latencia

La latencia total de apertura se modela como $T = t_{io} + t_{imp} + t_{parse} + t_{paint}$, donde la importación cumple $t_{imp} \approx 0$ si el módulo está precalentado. La tasa de acierto de la caché es $h = \frac{n_{hit}}{n_{hit} + n_{miss}}$ y el ahorro esperado vale $\mathbb{E}[\Delta T] = h \cdot \bar{t}_{imp}$.

#### 4.1.1 Distribución y percentiles

Si la latencia sigue una log-normal $T \sim \mathrm{LogN}(\mu, \sigma^2)$, el percentil $p$ es:

$$
T_p = \exp\!\left(\mu + \sigma\,\Phi^{-1}(p)\right), \qquad \Phi(z) = \frac{1}{\sqrt{2\pi}} \int_{-\infty}^{z} e^{-t^2/2}\, dt
$$

### 4.2 Álgebra lineal

La transformación afín que coloca una diapositiva en el lienzo combina escala, rotación y traslación:

$$
\begin{pmatrix} x' \\ y' \\ 1 \end{pmatrix} =
\begin{pmatrix} s\cos\theta & -s\sin\theta & t_x \\ s\sin\theta & s\cos\theta & t_y \\ 0 & 0 & 1 \end{pmatrix}
\begin{pmatrix} x \\ y \\ 1 \end{pmatrix}
$$

El factor de escala se recupera con el determinante del bloque lineal: $\det\begin{pmatrix} a & b \\ c & d \end{pmatrix} = ad - bc = s^2$.

### 4.3 Series y análisis de Fourier

$$
\begin{aligned}
\sum_{k=1}^{\infty} \frac{1}{k^2} &= \frac{\pi^2}{6} \\
f(x) &= \frac{a_0}{2} + \sum_{n=1}^{\infty} \left[ a_n \cos\left(\frac{2\pi n x}{L}\right) + b_n \sin\left(\frac{2\pi n x}{L}\right) \right] \\
\hat{f}(\xi) &= \int_{-\infty}^{\infty} f(x)\, e^{-2\pi i x \xi}\, dx \\
\lim_{n \to \infty} \left(1 + \frac{1}{n}\right)^{n} &= e
\end{aligned}
$$

### 4.4 Ecuaciones de Maxwell

$$
\begin{aligned}
\nabla \cdot \mathbf{E} &= \frac{\rho}{\varepsilon_0} &
\nabla \cdot \mathbf{B} &= 0 \\
\nabla \times \mathbf{E} &= -\frac{\partial \mathbf{B}}{\partial t} &
\nabla \times \mathbf{B} &= \mu_0 \mathbf{J} + \mu_0 \varepsilon_0 \frac{\partial \mathbf{E}}{\partial t}
\end{aligned}
$$

Y en forma integral, la ley de Gauss: $\oint_{\partial V} \mathbf{E} \cdot d\mathbf{A} = \frac{Q_{int}}{\varepsilon_0}$.

---

## 5. Implementación de referencia

### 5.1 Host nativo en Rust

```rust
use std::collections::HashMap;
use std::time::{Duration, Instant};

/// Caché LRU sencilla para respuestas del protocolo `uvplugin`.
pub struct ResponseCache {
    entries: HashMap<String, (Vec<u8>, Instant)>,
    ttl: Duration,
}

impl ResponseCache {
    pub fn new(ttl: Duration) -> Self {
        Self { entries: HashMap::new(), ttl }
    }

    pub fn get(&mut self, key: &str) -> Option<&[u8]> {
        let expired = matches!(self.entries.get(key), Some((_, at)) if at.elapsed() > self.ttl);
        if expired {
            self.entries.remove(key);
            return None;
        }
        self.entries.get(key).map(|(bytes, _)| bytes.as_slice())
    }

    pub fn cache_control(query: Option<&str>, chunk: bool) -> &'static str {
        let versioned = query.is_some_and(|q| q.split('&').any(|p| p.starts_with("v=") && p.len() > 2));
        if versioned || chunk { "public, max-age=31536000, immutable" } else { "no-cache" }
    }
}
```

### 5.2 Cargador en TypeScript

```typescript
type PluginFactory = (container: HTMLElement, host: HostContext) => Promise<PluginInstance>;

export class PluginLoader {
  private readonly inflight = new Map<string, Promise<PluginFactory>>();

  async preload(info: InstalledPluginInfo): Promise<void> {
    await Promise.all([this.ensureStyles(info), this.loadFactory(info)]).catch(() => undefined);
  }

  private loadFactory({ manifest }: InstalledPluginInfo): Promise<PluginFactory> {
    const key = `${manifest.id}@${manifest.version}`;
    let pending = this.inflight.get(key);
    if (!pending) {
      const url = `http://uvplugin.localhost/${manifest.id}/${manifest.entry}?v=${manifest.version}&t=0`;
      pending = import(/* @vite-ignore */ url).then((mod) => mod.default as PluginFactory);
      this.inflight.set(key, pending);
    }
    return pending;
  }
}
```

### 5.3 Consulta analítica en SQL

```sql
WITH aperturas AS (
  SELECT formato,
         duracion_ms,
         NTILE(100) OVER (PARTITION BY formato ORDER BY duracion_ms) AS percentil
  FROM metricas_apertura
  WHERE fecha >= DATE '2026-11-01'
    AND precalentado = TRUE
)
SELECT formato,
       COUNT(*)                                   AS muestras,
       ROUND(AVG(duracion_ms), 1)                 AS media_ms,
       MAX(duracion_ms) FILTER (WHERE percentil <= 95) AS p95_ms
FROM aperturas
GROUP BY formato
HAVING COUNT(*) > 100
ORDER BY p95_ms DESC;
```

### 5.4 Análisis en Python

```python
from dataclasses import dataclass
from statistics import quantiles


@dataclass(frozen=True)
class Medicion:
    formato: str
    duracion_ms: float
    precalentado: bool


def resumen(mediciones: list[Medicion]) -> dict[str, dict[str, float]]:
    """Devuelve P50 y P95 por formato, solo con pestañas precalentadas."""
    por_formato: dict[str, list[float]] = {}
    for m in mediciones:
        if m.precalentado:
            por_formato.setdefault(m.formato, []).append(m.duracion_ms)
    return {
        formato: {"p50": q[49], "p95": q[94]}
        for formato, valores in por_formato.items()
        if len(valores) >= 2 and (q := quantiles(valores, n=100))
    }
```

---

## 6. Datos de referencia

### 6.1 Matriz de compatibilidad

| Formato | Plugin | Versión | Lectura | Edición | Exportar | Chunks | Apertura P95 | Notas |
| :--- | :--- | :---: | :---: | :---: | :---: | ---: | ---: | :--- |
| PDF | `visor.pdf` | 1.0.5 | ✅ | ✅ | ✅ | 0 | 180 ms | Worker propio de pdf.js |
| Markdown | `visor.md` | 1.1.0 | ✅ | ✅ | ✅ | 121 | 148 ms | Mermaid, Chart.js y KaTeX diferidos |
| Word | `visor.docx` | 1.3.1 | ✅ | ✅ | ✅ | 0 | 236 ms | Convierte `.doc` y `.rtf` |
| Excel / CSV | `visor.xlsx` | 1.3.0 | ✅ | ✅ | ✅ | 9 | 210 ms | Dashboard bajo demanda |
| Código | `visor.code` | 1.1.0 | ✅ | ✅ | ⚠️ | 39 | 65 ms | Gramáticas por extensión |
| PowerPoint | `visor.pptx` | 1.1.0 | ✅ | ✅ | ✅ | 0 | 120 ms | Edición WYSIWYG |
| Imagen RAW | — | — | ❌ | ❌ | ❌ | — | — | ~~Previsto en 2.x~~ Pospuesto |

### 6.2 Inventario desde CSV

```csv
Servidor,Región,CPU (núcleos),RAM (GB),Latencia media (ms),Estado
orion-eu-01,Madrid,16,64,12.4,Activo
orion-eu-02,Fráncfort,32,128,18.9,Activo
"orion-us-01, réplica",Virginia,32,128,94.2,Mantenimiento
orion-ap-01,Tokio,24,96,171.6,Activo
orion-sa-01,São Paulo,8,32,203.3,Degradado
```

---

## 7. Plan de trabajo

### 7.1 Lista de tareas

- [x] Dividir los plugins pesados en chunks con hash.
- [x] Servir recursos versionados con `Cache-Control: immutable`.
- [x] Pre-calentar plugins en periodos de inactividad.
- [ ] Medir el impacto del CodeCache en equipos con disco HDD.
  - [x] Preparar el banco de pruebas.
  - [ ] Ejecutar 50 arranques en frío.
- [ ] Publicar la versión 3.0 estable.

### 7.2 Hitos

1. **Fase alfa** — validación interna con 10 usuarios.
2. **Fase beta** — despliegue al 20 % de la base instalada.
   1. Monitorización de errores en tiempo real.
   2. Encuesta de satisfacción a los 7 días.
3. **Disponibilidad general** — previsto para el T1 de 2027.

---

## 8. Notación y detalles tipográficos

- Fórmulas químicas con subíndices: H~2~O, CO~2~ y C~6~H~12~O~6~.
- Potencias con superíndices: 2^10^ = 1024, la notación de área m^2^ y el ordinal 1^er^ puesto.
- Texto ==resaltado en amarillo== para los puntos críticos, **negrita**, *cursiva*, ***ambas***, ~~tachado~~ y `código en línea`.
- Emojis por código corto: :white_check_mark: listo, :warning: atención, :bar_chart: métricas, :gear: configuración, :zap: rendimiento, :tada: celebración.
- Atajos de teclado: `Ctrl` + `Mayús` + `P`.
- Enlace automático: https://example.com/orion/docs y enlace con texto [documentación interna](https://example.com/orion).

> «La optimización prematura es la raíz de todos los males, pero la falta de medición es la raíz de todas las regresiones.»
> — Principio interno del equipo de rendimiento[^cita]

---

## 9. Conclusiones

La versión 3.0 cumple el objetivo de latencia en todos los formatos salvo Word, que queda ligeramente por encima del umbral en el percentil 95[^word]. El pre-calentamiento reduce el primer cambio de pestaña en un 60 % de media, y la caché inmutable permite reutilizar el bytecode compilado entre arranques.

[^estres]: El archivo está diseñado para ejercitar todas las extensiones del renderizador a la vez y detectar interferencias entre ellas.
[^cita]: Cita apócrifa usada solo como ejemplo de bloque de cita con atribución.
[^word]: El motor de paginación de Word realiza una segunda pasada de maquetación que todavía no se ha diferido.
