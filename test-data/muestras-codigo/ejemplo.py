#!/usr/bin/env python3
"""Analiza el catálogo de plugins de Visor Universal y muestra un resumen.

El script lee el archivo `config.json` que acompaña a esta muestra, valida su
estructura y ofrece un resumen por consola o en formato JSON.

Ejemplos de uso:
    python ejemplo.py
    python ejemplo.py --archivo config.json --buscar markdown
    python ejemplo.py --solo-activos --json
"""

from __future__ import annotations

import argparse
import json
import sys
import unicodedata
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence


@dataclass(frozen=True)
class Plugin:
    """Representa un plugin declarado en el catálogo."""

    identificador: str
    nombre: str
    version: str
    habilitado: bool
    extensiones: tuple[str, ...]
    capacidades: tuple[str, ...]

    @property
    def firma(self) -> str:
        """Devuelve una firma legible, por ejemplo «visor.pdf v1.0.0»."""
        return f"{self.identificador} v{self.version}"

    def coincide(self, termino: str) -> bool:
        """Busca un término sin distinguir mayúsculas ni acentos."""
        objetivo = _normalizar(termino)
        campos = (
            self.identificador,
            self.nombre,
            self.version,
            *self.extensiones,
            *self.capacidades,
        )
        return any(objetivo in _normalizar(campo) for campo in campos)


def _normalizar(texto: str) -> str:
    """Convierte «Búsqueda» en «busqueda» para comparaciones amables."""
    descompuesto = unicodedata.normalize("NFD", texto.casefold())
    return "".join(
        caracter
        for caracter in descompuesto
        if unicodedata.category(caracter) != "Mn"
    )


def _texto(valor: Any, campo: str, indice: int) -> str:
    if not isinstance(valor, str) or not valor.strip():
        raise ValueError(f"El plugin #{indice} no tiene un «{campo}» de texto válido.")
    return valor.strip()


def _booleano(valor: Any, campo: str, indice: int) -> bool:
    if not isinstance(valor, bool):
        raise ValueError(f"El plugin #{indice} no tiene un «{campo}» booleano válido.")
    return valor


def _lista_texto(valor: Any, campo: str, indice: int) -> tuple[str, ...]:
    if not isinstance(valor, list) or not all(isinstance(item, str) for item in valor):
        raise ValueError(f"El plugin #{indice} no tiene una lista válida en «{campo}».")
    return tuple(item.strip() for item in valor if item.strip())


def cargar_plugins(ruta: Path) -> list[Plugin]:
    """Carga y valida los plugins desde el JSON indicado."""
    try:
        datos = json.loads(ruta.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise ValueError(f"No existe el archivo «{ruta}».") from error
    except json.JSONDecodeError as error:
        raise ValueError(
            f"El JSON no es válido en la línea {error.lineno}, columna {error.colno}: "
            f"{error.msg}."
        ) from error

    if not isinstance(datos, dict):
        raise ValueError("La raíz del JSON debe ser un objeto.")

    crudos = datos.get("plugins")
    if not isinstance(crudos, list) or not crudos:
        raise ValueError("El catálogo debe incluir una lista «plugins» no vacía.")

    plugins: list[Plugin] = []
    for indice, crudo in enumerate(crudos, start=1):
        if not isinstance(crudo, dict):
            raise ValueError(f"El plugin #{indice} debe ser un objeto.")
        plugins.append(
            Plugin(
                identificador=_texto(crudo.get("id"), "id", indice),
                nombre=_texto(crudo.get("nombre"), "nombre", indice),
                version=_texto(crudo.get("version"), "version", indice),
                habilitado=_booleano(crudo.get("habilitado"), "habilitado", indice),
                extensiones=_lista_texto(crudo.get("extensiones"), "extensiones", indice),
                capacidades=_lista_texto(crudo.get("capacidades"), "capacidades", indice),
            )
        )
    return plugins


def resumir(plugins: Sequence[Plugin]) -> dict[str, Any]:
    """Construye un resumen serializable del catálogo."""
    activos = sum(1 for plugin in plugins if plugin.habilitado)
    extensiones = Counter(
        extension
        for plugin in plugins
        if plugin.habilitado
        for extension in plugin.extensiones
    )
    capacidades = Counter(
        capacidad
        for plugin in plugins
        if plugin.habilitado
        for capacidad in plugin.capacidades
    )
    return {
        "total": len(plugins),
        "activos": activos,
        "inactivos": len(plugins) - activos,
        "extensiones": dict(sorted(extensiones.items())),
        "capacidades": dict(capacidades.most_common()),
    }


def imprimir_tabla(plugins: Sequence[Plugin], resumen: dict[str, Any]) -> None:
    """Muestra el catálogo en una tabla de texto legible."""
    ancho_nombre = max((len(plugin.nombre) for plugin in plugins), default=8)
    ancho_estado = 12
    separador = ancho_nombre + 44
    print("Catálogo de plugins de Visor Universal")
    print("=" * separador)
    print(
        f"{'Plugin':<{ancho_nombre}}  {'Versión':<8}  "
        f"{'Estado':<{ancho_estado}}  Extensiones"
    )
    print("-" * separador)

    for plugin in plugins:
        estado = "Activo" if plugin.habilitado else "Desactivado"
        extensiones = ", ".join(f".{extension}" for extension in plugin.extensiones)
        print(
            f"{plugin.nombre:<{ancho_nombre}}  {plugin.version:<8}  "
            f"{estado:<{ancho_estado}}  {extensiones}"
        )

    print("-" * separador)
    print(f"Total: {resumen['total']} plugins · {resumen['activos']} activos")
    print(f"Extensiones disponibles: {', '.join(resumen['extensiones']) or 'ninguna'}")
    print(f"Capacidades: {', '.join(resumen['capacidades']) or 'ninguna'}")


def main(argv: Sequence[str] | None = None) -> int:
    """Punto de entrada del script."""
    parser = argparse.ArgumentParser(
        description="Resume el catálogo de plugins de Visor Universal.",
        epilog="Ejemplo: python ejemplo.py --solo-activos --buscar pdf",
    )
    parser.add_argument(
        "--archivo",
        type=Path,
        default=Path(__file__).with_name("config.json"),
        help="Ruta al catálogo JSON (por defecto: config.json junto al script).",
    )
    parser.add_argument(
        "--buscar",
        metavar="TEXTO",
        help="Filtra por nombre, id, versión, extensión o capacidad.",
    )
    parser.add_argument(
        "--solo-activos",
        action="store_true",
        help="Muestra únicamente los plugins habilitados.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        dest="salida_json",
        help="Imprime el resultado en JSON en lugar de una tabla.",
    )
    parser.add_argument(
        "--version",
        action="version",
        version="%(prog)s 1.0.0",
    )
    argumentos = parser.parse_args(argv)

    try:
        plugins = cargar_plugins(argumentos.archivo)
    except ValueError as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1

    if argumentos.buscar:
        plugins = [plugin for plugin in plugins if plugin.coincide(argumentos.buscar)]
    if argumentos.solo_activos:
        plugins = [plugin for plugin in plugins if plugin.habilitado]

    resumen = resumir(plugins)
    if argumentos.salida_json:
        print(
            json.dumps(
                {
                    "archivo": str(argumentos.archivo),
                    "filtro": argumentos.buscar,
                    "solo_activos": argumentos.solo_activos,
                    "resumen": resumen,
                    "plugins": [
                        {
                            "id": plugin.identificador,
                            "nombre": plugin.nombre,
                            "version": plugin.version,
                            "habilitado": plugin.habilitado,
                            "extensiones": list(plugin.extensiones),
                            "capacidades": list(plugin.capacidades),
                        }
                        for plugin in plugins
                    ],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    elif not plugins:
        print("No hay plugins que coincidan con los filtros.")
    else:
        imprimir_tabla(plugins, resumen)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
