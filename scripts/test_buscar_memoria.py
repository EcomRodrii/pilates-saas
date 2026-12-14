import subprocess
import tempfile
import unittest
import sys
from pathlib import Path

SCRIPT = Path(__file__).resolve().with_name("buscar-memoria.py")


class TestBuscarMemoria(unittest.TestCase):

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

        self.memory("pagos-stripe.md", "project", "Cobros y facturación")
        self.memory("seguridad-rls.md", "project", "Permisos y aislamiento")
        self.memory("feedback-pagos.md", "feedback", "Normas sobre pagos")
        self.memory("MEMORY.md", "project", "Stripe")
        self.memory("indice-historico.md", "project", "Stripe")

    def memory(self, name, kind, description):
        (self.root / name).write_text(
            f"---\ntype: {kind}\ndescription: {description}\n---\n",
            encoding="utf-8"
        )

    def search(self, *args):
        return subprocess.check_output(
            [sys.executable, str(SCRIPT),
             "--memory-dir", str(self.root), *args],
            text=True
        )

    def test_busqueda(self):
        self.assertIn("pagos-stripe.md", self.search("stripe"))

    def test_acentos(self):
        self.assertIn("pagos-stripe.md", self.search("facturacion"))

    def test_tipo(self):
        result = self.search("pagos", "--type", "feedback")
        self.assertIn("feedback-pagos.md", result)
        self.assertNotIn("pagos-stripe.md", result)

    def test_excluir_indices(self):
        result = self.search("stripe")
        self.assertNotIn("MEMORY.md", result)
        self.assertNotIn("indice-historico.md", result)

    def test_limite(self):
        result = self.search("pagos", "--limit", "1")
        self.assertEqual(result.count("] "), 1)

    def test_symlink(self):
        (self.root / "stripe-externo.md").symlink_to(SCRIPT)
        result = self.search("stripe")
        self.assertNotIn("stripe-externo.md", result)
        self.assertIn("Archivos omitidos: 1", result)

    def test_archivo_grande(self):
        (self.root / "stripe-grande.md").write_bytes(
            b"x" * (1024 * 1024 + 1)
        )
        result = self.search("stripe")
        self.assertNotIn("stripe-grande.md", result)
        self.assertIn("Archivos omitidos: 1", result)

    def test_sin_resultados(self):
        self.assertIn("Coincidencias: 0", self.search("xyz987"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
