"""The spacing and type rules in static/style.css, checked so they cannot drift."""
import re
from pathlib import Path

CSS = re.sub(r"/\*.*?\*/", "", (Path(__file__).parents[1] / "static/style.css").read_text(encoding="utf-8"), flags=re.S)
CSS = re.sub(r"@media[^{]*", "@media", CSS)  # breakpoints are not space
SPACE = r"(?<![\w-])(padding|margin|gap|width|height|min-height|min-width|inset|border-radius)[\w-]*:([^;}]+)"


def test_space_sits_on_the_grid():
    # 1 to 3 pixels is a hairline, not space.
    off = [f"{name}:{value}" for name, value in re.findall(SPACE, CSS)
           for px in re.findall(r"(\d+(?:\.\d+)?)px", value) if float(px) > 3 and float(px) % 4]
    assert not off


def test_type_only_comes_from_the_scale():
    assert "font-size" not in CSS
    assert "line-height" not in CSS
    sizes = {int(s) for s in re.findall(r"(\d+)px/\d+px", CSS)}
    assert sizes == {12, 14, 16, 20, 24, 32, 40, 48, 64, 96}


def test_line_heights_sit_on_the_grid():
    assert all(int(height) % 4 == 0 for height in re.findall(r"\d+px/(\d+)px", CSS))
