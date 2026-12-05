"""Contract checks for GROMACS Studio themes, Arial+YaHei fonts, and plotting palettes."""

import py_compile
from pathlib import Path
import unittest

REPO_ROOT = Path(__file__).resolve().parent.parent


class FrontendContractTests(unittest.TestCase):
    def test_five_themes_and_arial_yahei_fonts(self):
        css = (REPO_ROOT / "src" / "index.css").read_text(encoding="utf-8")
        self.assertIn('"Arial"', css)
        self.assertIn('"Microsoft YaHei"', css)
        for theme in ("light", "ivory", "graphite", "nord", "midnight"):
            self.assertIn(f'[data-theme="{theme}"]', css)

        types_ts = (REPO_ROOT / "src" / "types" / "gromacs.ts").read_text(encoding="utf-8")
        for theme in ("light", "ivory", "graphite", "nord", "midnight"):
            self.assertIn(f'"{theme}"', types_ts)

    def test_six_scientific_palettes_and_svg_export_present(self):
        xvg_panel = (REPO_ROOT / "src" / "panels" / "XvgAnalyzerPanel.tsx").read_text(
            encoding="utf-8"
        )
        for palette in (
            "opv_binary",
            "opv_ternary",
            "nature_npg",
            "adv_mater",
            "jacs_acs",
            "science_aaas",
        ):
            self.assertIn(palette, xvg_panel)
        self.assertIn("renderToSVGString", xvg_panel)
        self.assertIn("pixelRatio: 4", xvg_panel)
        self.assertIn("fontWeight: 700", xvg_panel)
        self.assertIn("borderWidth: 1.8", xvg_panel)

    def test_mcp_smoke_script_compiles(self):
        py_compile.compile(str(REPO_ROOT / "tests" / "mcp_job_smoke.py"), doraise=True)


if __name__ == "__main__":
    unittest.main()
