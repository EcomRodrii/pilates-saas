import unittest
from unittest.mock import patch
from check_seo import Document, inspect, robot_allowed, sitemap_urls

GOOD = '''<html><head><title>Mi estudio</title><meta name="description" content="Reservas de clases"><link rel="canonical" href="https://example.test/estudio"><script type="application/ld+json">{"@context":"https://schema.org","@type":"LocalBusiness","name":"Mi estudio"}</script></head><body><h1>Mi estudio</h1></body></html>'''

class Checks(unittest.TestCase):
    def test_server_metadata_and_schema(self):
        x = inspect('https://example.test/estudio', 'https://example.test/estudio', 200, {}, GOOD)
        self.assertEqual(x['errors'], [])
        self.assertEqual(x['schemaTypes'], ['LocalBusiness'])
        self.assertEqual(x['h1'], 1)

    def test_noindex_header_and_malformed_schema(self):
        x = inspect('x', 'x', 200, {'X-Robots-Tag': 'noindex'}, GOOD.replace('"@context"', 'oops'))
        self.assertIn('Public page has noindex', x['errors'])
        self.assertTrue(any('Invalid JSON-LD' in e for e in x['errors']))

    def test_private_redirect_to_indexable_page_is_failure(self):
        self.assertTrue(inspect('https://example.test/login', 'https://example.test/', 200, {}, GOOD, True)['errors'])
        self.assertFalse(inspect('x', 'x', 401, {}, '', True)['errors'])

    def test_robots_longest_match_and_tie(self):
        rules = 'User-agent: *\nDisallow: /network\nAllow: /network/estudios\nDisallow: /api/*\nAllow: /api/schema$'
        self.assertTrue(robot_allowed(rules, '/network/estudios/mi-estudio'))
        self.assertFalse(robot_allowed(rules, '/network/mensajes'))
        self.assertTrue(robot_allowed(rules, '/api/schema'))
        self.assertFalse(robot_allowed(rules, '/api/schema/private'))
        self.assertTrue(robot_allowed('User-agent: *\nDisallow: /a\nAllow: /a', '/a'))

    def test_canonical_duplicates_and_missing_titles(self):
        x = inspect('x', 'x', 200, {}, GOOD.replace('<title>Mi estudio</title>', '').replace('</head>', '<link rel="canonical" href="https://example.test/"></head>'))
        self.assertIn('Expected one nonempty title', x['errors'])
        self.assertIn('Expected exactly one canonical', x['errors'])

    def test_sitemap_does_not_crawl_image_locations(self):
        xml = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"><url><loc>https://example.test/estudio</loc><image:image><image:loc>https://example.test/foto.jpg</image:loc></image:image></url></urlset>'
        with patch('check_seo.fetch', return_value=(200, 'https://example.test/sitemap.xml', {}, xml)):
            urls, report = sitemap_urls('https://example.test', 20)
        self.assertEqual(urls, ['https://example.test/estudio'])
        self.assertEqual(report['totalUrls'], 1)

if __name__ == '__main__':
    unittest.main()
