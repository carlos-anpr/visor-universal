# Visor Universal — Demostración completa de Markdown

> Documento de prueba integral para validar el plugin **Visor Markdown**.
> Incluye encabezados H1–H4, alertas de GitHub, listas de tareas interactivas, tablas, código resaltado, matemáticas KaTeX, diagramas Mermaid, gráficos Chart.js, datos CSV y notas al pie.
>
> **Archivo:** `test-data/muestra-markdown.md` · **Formato:** Markdown + GFM · **Modo recomendado:** Dividida

Este documento está pensado para comprobar de un vistazo el renderizado en vivo del plugin oficial[^plugin] y sirve como banco de pruebas manual para temas claro y oscuro, búsqueda, índice y exportación.

---

## 1. Encabezados H1–H4

### 1.1 Encabezado de nivel 3

#### 1.1.1 Encabezado de nivel 4: detalles del contrato

Los encabezados deben mostrarse en la vista previa con su jerarquía visual, aparecer en el índice lateral y permitir saltar a su sección sin desplazar la interfaz completa del host.

##### Nota adicional

El plugin también admite niveles inferiores, pero esta demostración se centra en **H1, H2, H3 y H4**, que son los que usa la documentación real de Visor Universal.

---

## 2. Alertas estilo GitHub

> [!NOTE]
> Esta es una **nota** informativa. Sirve para aportar contexto sin interrumpir la lectura.

> [!TIP]
> Un **consejo** práctico: usa `Ctrl+Mayús+M` para alternar entre Editor, Dividida y Vista previa.

> [!IMPORTANT]
> Un aviso **importante**: los documentos se procesan localmente y nunca se envían a un servidor externo.

> [!WARNING]
> Una **advertencia**: si cierras una pestaña con cambios sin guardar, el shell pedirá confirmación antes de descartarlos.

> [!CAUTION]
> Una **precaución** de seguridad: revisa siempre la ruta de destino antes de sobrescribir un archivo existente.

Las alertas anteriores siguen la sintaxis de GitHub[^github] y deben conservar sus iconos, colores y títulos en español al cambiar de tema.

---

## 3. Lista de tareas clicable

- [x] Comprobar los encabezados H1, H2, H3 y H4.
- [x] Verificar las cinco alertas de GitHub.
- [x] Renderizar el diagrama Mermaid.
- [x] Dibujar el gráfico de Chart.js.
- [ ] Revisar la tabla CSV en tema oscuro.
- [ ] Exportar el documento a HTML autocontenido.
  - [x] Comprobar que los gráficos se exportan como PNG.
  - [ ] Revisar las fuentes KaTeX en el HTML resultante.
- [ ] Imprimir el documento y confirmar que no se rompe el diseño.

Haz clic en cualquier casilla de la vista previa: el plugin debe alternar `[ ]` ↔ `[x]` en la línea correspondiente del editor.

---

## 4. Tabla Markdown

| Función | Atajo | Estado | Cobertura | Notas |
| :--- | :---: | :---: | ---: | :--- |
| Abrir documento | `Ctrl+O` | Listo | 100 % | Filtros dinámicos por plugin |
| Guardar | `Ctrl+S` | Listo | 100 % | Escritura atómica en Rust |
| Guardar como | `Ctrl+Mayús+S` | Listo | 100 % | Actualiza la ruta de la pestaña |
| Buscar y reemplazar | `Ctrl+F` / `Ctrl+H` | Listo | 95 % | Barra flotante y contador |
| Vista dividida | `Ctrl+Mayús+M` | Listo | 100 % | Divisor arrastrable |
| Exportar HTML | `Ctrl+E` | En pruebas | 80 % | CSS, SVG y PNG incrustados |

La tabla usa alineaciones distintas por columna para comprobar que el renderizador respeta la fila de separación de GFM[^gfm].

---

## 5. Código resaltado

### 5.1 Rust con resaltado de sintaxis

```rust
use std::collections::HashMap;

#[derive(Debug, Clone)]
struct Documento {
    titulo: String,
    extension: String,
    paginas: usize,
}

/// Agrupa el número de páginas por extensión de archivo.
fn paginas_por_formato(documentos: &[Documento]) -> HashMap<String, usize> {
    let mut conteo: HashMap<String, usize> = HashMap::new();

    for documento in documentos {
        // Cada extensión acumula el total de páginas de sus documentos.
        *conteo
            .entry(documento.extension.clone())
            .or_insert(0) += documento.paginas;
    }

    conteo
}

fn main() {
    let documentos = vec![
        Documento {
            titulo: "Informe anual".into(),
            extension: "pdf".into(),
            paginas: 12,
        },
        Documento {
            titulo: "Notas de reunión".into(),
            extension: "md".into(),
            paginas: 1,
        },
        Documento {
            titulo: "Presentación comercial".into(),
            extension: "pdf".into(),
            paginas: 8,
        },
    ];

    println!("Páginas por formato: {:?}", paginas_por_formato(&documentos));
}
```

### 5.2 JavaScript con resaltado de sintaxis

```js
const plugins = [
  { id: 'visor.pdf', extensiones: ['pdf'], activo: true },
  { id: 'visor.md', extensiones: ['md', 'markdown'], activo: true },
  { id: 'visor.docx', extensiones: ['docx', 'doc'], activo: false },
];

async function abrirDocumento(ruta) {
  const extension = ruta.split('.').pop()?.toLowerCase();
  const plugin = plugins.find(
    (item) => item.activo && item.extensiones.includes(extension)
  );

  if (!plugin) {
    throw new Error(`No hay un plugin activo para ".${extension}".`);
  }

  // invoke devuelve un ArrayBuffer con los bytes crudos del archivo.
  const respuesta = await window.__TAURI__.core.invoke('read_file_bytes', {
    path: ruta,
  });
  const bytes = new Uint8Array(respuesta);

  console.log(`${plugin.id}: ${bytes.byteLength} bytes leídos de ${ruta}`);
  return bytes;
}

abrirDocumento('C:\\Documentos\\informe.pdf').catch((error) => {
  console.error('No se pudo abrir el documento:', error.message);
});
```

Ambos bloques deben mostrar la etiqueta del lenguaje, colores de sintaxis y el botón **Copiar** funcional.

---

## 6. Fórmulas con KaTeX

### 6.1 Fórmulas en línea

La equivalencia entre masa y energía se expresa como $E = mc^2$. En un triángulo rectángulo se cumple $a^2 + b^2 = c^2$, el área de un círculo es $A = \pi r^2$ y la probabilidad condicionada se escribe $P(A \mid B)$.

### 6.2 Fórmulas en bloque

$$
P(A \mid B) = \frac{P(B \mid A)\,P(A)}{P(B)}
$$

$$
\begin{aligned}
\sum_{i=1}^{n} i &= \frac{n(n+1)}{2} \\
\int_{0}^{1} x^2 \, dx &= \frac{1}{3} \\
e^{i\pi} + 1 &= 0
\end{aligned}
$$

Las fórmulas deben renderizarse con KaTeX, respetar el tamaño del contenedor y usar las fuentes locales empaquetadas en el plugin.

---

## 7. Diagrama Mermaid

```mermaid
flowchart TD
    A["Abrir documento"] --> B{"¿Extensión compatible?"}
    B -->|Sí| C["Resolver plugin"]
    B -->|No| D["Mostrar aviso"]
    C --> E["Cargar módulo ES"]
    E --> F{"¿Carga correcta?"}
    F -->|Sí| G["Montar editor"]
    F -->|No| H["Pantalla de error"]
    D --> I["Instalar plugin"]
    I --> C
    G --> J["Editar y guardar"]
    J --> K["Escritura atómica"]
```

El diagrama debe adaptarse automáticamente al tema claro u oscuro cuando se cambia el tema desde el shell.

---

## 8. Gráfico con Chart.js

```chart
{
  "type": "bar",
  "data": {
    "labels": ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio"],
    "datasets": [
      {
        "label": "Documentos abiertos",
        "data": [128, 164, 143, 198, 221, 246],
        "backgroundColor": "rgba(0, 103, 192, 0.68)",
        "borderColor": "rgb(0, 103, 192)",
        "borderWidth": 1,
        "borderRadius": 4
      },
      {
        "label": "Plugins activos",
        "data": [42, 55, 61, 73, 88, 96],
        "backgroundColor": "rgba(16, 124, 16, 0.62)",
        "borderColor": "rgb(16, 124, 16)",
        "borderWidth": 1,
        "borderRadius": 4
      }
    ]
  },
  "options": {
    "responsive": true,
    "maintainAspectRatio": false,
    "plugins": {
      "title": {
        "display": true,
        "text": "Actividad mensual de Visor Universal"
      },
      "legend": {
        "position": "bottom"
      }
    },
    "scales": {
      "y": {
        "beginAtZero": true,
        "title": {
          "display": true,
          "text": "Cantidad"
        }
      }
    }
  }
}
```

El bloque anterior es JSON válido de Chart.js[^chart]. Al cambiar el tema, el gráfico debe volver a dibujarse con colores legibles y sin dejar instancias antiguas en memoria.

---

## 9. Tabla desde CSV

```csv
Producto,Categoría,Precio,Stock,Disponible
Teclado mecánico,Periféricos,89.90,24,Sí
Ratón inalámbrico,Periféricos,39.50,58,Sí
"Monitor 27 pulgadas, IPS",Pantallas,249.00,12,Sí
"Soporte de aluminio, ajustable",Accesorios,34.90,41,Sí
Webcam Full HD,Vídeo,59.95,7,No
```

La vista previa debe convertir este bloque en una tabla con cabecera, filas alternas y el campo entre comillas tratado como un único valor.

---

## 10. Notas al pie

Las notas al pie permiten añadir aclaraciones sin interrumpir el hilo del documento[^notas]. El plugin debe numerarlas automáticamente, enlazarlas en ambos sentidos y mantenerlas visibles al final de la vista previa.

También conviene comprobar que las notas conviven con el resto de extensiones: alertas, tablas, tareas, Mermaid y KaTeX[^convivencia].

---

## 11. Cierre

Si todos los elementos anteriores se muestran correctamente, el plugin **Visor Markdown** está listo para abrir documentación real:

- Encabezados H1–H4 y tabla de contenidos.
- Alertas de GitHub con iconos y títulos traducidos.
- Listas de tareas clicables.
- Tabla Markdown y tabla generada desde CSV.
- Código Rust y JavaScript resaltado.
- Fórmulas KaTeX en línea y en bloque.
- Diagrama Mermaid y gráfico Chart.js.
- Notas al pie, búsqueda, tema claro/oscuro y exportación HTML.

---

[^plugin]: El plugin **Visor Markdown** forma parte de los plugins integrados de Visor Universal y se puede desactivar, reinstalar o actualizar desde el gestor de plugins sin reiniciar la aplicación.

[^github]: La sintaxis de alertas (`> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]` y `> [!CAUTION]`) sigue el formato de GitHub Flavored Markdown y se transforma en bloques con icono y color propio.

[^gfm]: GFM (GitHub Flavored Markdown) añade tablas, listas de tareas, tachado y enlaces automáticos al Markdown original. Las alineaciones de esta tabla se definen con dos puntos en la fila separadora.

[^chart]: El bloque `chart` contiene directamente un objeto de configuración de Chart.js. El plugin crea el gráfico con `new Chart(canvas, config)` y destruye la instancia anterior en cada re-renderizado.

[^notas]: Las notas al pie se escriben con una referencia numerada en el texto y una definición al final del documento. Pueden incluir **negrita**, `código` y enlaces.

[^convivencia]: Esta nota comprueba que el plugin de notas al pie no interfiere con KaTeX, Mermaid ni los bloques de código del resto del documento.
