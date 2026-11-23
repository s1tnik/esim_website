"""Refresh the local GeoNames snapshot. No database or supplier calls.
Source and attribution: src/data/README.md. Python standard library only.
"""
import datetime
import io
import json
from pathlib import Path
import urllib.request
import zipfile

BASE = "https://download.geonames.org/export/dump/"

def download(name):
    with urllib.request.urlopen(BASE + name, timeout=30) as response:
        data = response.read(20_000_001)
    if len(data) > 20_000_000:
        raise ValueError("Unexpectedly large source file")
    return data

def main():
    cities = []
    with zipfile.ZipFile(io.BytesIO(download("cities15000.zip"))) as archive:
        for line in archive.read("cities15000.txt").decode("utf-8").splitlines():
            c = line.split("\t")
            aliases = list(dict.fromkeys([c[1], c[2]] + [
                value for value in c[3].split(",") if value and (
                    all(ord(char) < 256 for char in value)
                    or any("А" <= char <= "я" or char in "Ёё" for char in value)
                )
            ]))
            cities.append({"id": c[0], "name": c[2] or c[1], "country": c[8], "population": int(c[14] or 0), "aliases": aliases})
    countries = []
    for line in download("countryInfo.txt").decode("utf-8").splitlines():
        if line and not line.startswith("#"):
            c = line.split("\t")
            countries.append({"code": c[0], "nameEn": c[4], "continent": c[8]})
    if len(cities) < 20_000 or len(countries) < 200:
        raise ValueError("Incomplete GeoNames snapshot; existing files were preserved")
    directory = Path(__file__).resolve().parent.parent / "src" / "data"
    for name, rows in [("cities", cities), ("countries", countries)]:
        (directory / f"{name}.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"GeoNames updated {datetime.date.today()}: {len(cities)} cities, {len(countries)} countries. Attribution: src/data/README.md")

if __name__ == "__main__":
    main()
