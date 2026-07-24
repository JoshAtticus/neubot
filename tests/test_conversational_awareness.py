import unittest
from backend.core.semantic_parser import SemanticParser
from backend.core.session import clear_conversation_session
from backend.database import get_db_connection

class TestConversationalAwareness(unittest.TestCase):
    def setUp(self):
        self.parser = SemanticParser()
        self.session_id = "test_session_123"
        clear_conversation_session(self.session_id)
        with get_db_connection() as conn:
            conn.cursor().execute("DELETE FROM requests")
            conn.commit()

    def test_joke_followup_scenario(self):
        # 1. Ask a joke
        resp1, widgets1, thoughts1, _ = self.parser.process("Tell me a joke", session_id=self.session_id)
        self.assertTrue(len(resp1) > 0)
        
        # 2. Ask "Another one"
        resp2, widgets2, thoughts2, _ = self.parser.process("Another one", session_id=self.session_id)
        self.assertTrue(len(resp2) > 0)
        self.assertNotEqual(resp1, resp2, "Joke should not be repeated immediately")

        # 3. Ask "Tell me another"
        resp3, widgets3, thoughts3, _ = self.parser.process("Tell me another", session_id=self.session_id)
        self.assertTrue(len(resp3) > 0)
        self.assertNotEqual(resp2, resp3, "Joke should be different")

    def test_repetition_scenario(self):
        # 1. Ask math calculation
        resp1, _, _, _ = self.parser.process("What's 1 + 1", session_id=self.session_id)
        self.assertIn("2", resp1)

        # 2. Ask "Can you repeat that?"
        resp2, _, thoughts2, _ = self.parser.process("Can you repeat that?", session_id=self.session_id)
        self.assertEqual(resp1, resp2, "Should repeat the exact previous response")

        # 3. Ask "Say that again"
        resp3, _, thoughts3, _ = self.parser.process("Say that again", session_id=self.session_id)
        self.assertEqual(resp1, resp3, "Should repeat response again")

    def test_location_followup_weather_scenario(self):
        # 1. Weather in Perth
        resp1, _, _, _ = self.parser.process("What's the weather in Perth?", session_id=self.session_id)
        self.assertIn("Perth", resp1)

        # 2. What about Seattle?
        resp2, _, thoughts2, _ = self.parser.process("What about Seattle?", session_id=self.session_id)
        self.assertIn("Seattle", resp2)

    def test_sequential_math_continuation(self):
        # 1. Calculate 15 * 4
        resp1, _, _, _ = self.parser.process("What's 15 * 4", session_id=self.session_id)
        self.assertIn("60", resp1)

        # 2. Plus 20
        resp2, _, thoughts2, _ = self.parser.process("Plus 20", session_id=self.session_id)
        self.assertIn("80", resp2)

    def test_cross_tool_location_transfer(self):
        # 1. Weather in Perth
        resp1, _, _, _ = self.parser.process("What's the weather in Perth?", session_id=self.session_id)
        self.assertIn("Perth", resp1)

        # 2. What time is it?
        resp2, _, thoughts2, _ = self.parser.process("What time is it?", session_id=self.session_id)
        self.assertIn("Perth", resp2)

    def test_pending_entity_clarification(self):
        # 1. What's the weather? (missing location)
        resp1, _, _, _ = self.parser.process("What's the weather?", session_id=self.session_id)
        self.assertIn("specify a city or place", resp1)

        # 2. Perth
        resp2, _, _, _ = self.parser.process("Perth", session_id=self.session_id)
        self.assertIn("Perth", resp2)

    def test_spell_checker_corrections(self):
        # Test typo corrections while preserving proper nouns
        corrected1 = self.parser._spell_check_query("wether in Perth")
        self.assertEqual(corrected1, "weather in Perth")

        corrected2 = self.parser._spell_check_query("waht is 1 + 1")
        self.assertEqual(corrected2, "what is 1 + 1")

        corrected3 = self.parser._spell_check_query("tel me a joke")
        self.assertEqual(corrected3, "tell me a joke")

        corrected4 = self.parser._spell_check_query("anothr one")
        self.assertEqual(corrected4, "another one")

        corrected5 = self.parser._spell_check_query("what is the temprature in Perth")
        self.assertEqual(corrected5, "what is the temperature in Perth")

    def test_spell_checked_query_processing(self):
        # Test full query processing with typos
        resp, _, thoughts, _ = self.parser.process("tel me a joke", session_id=self.session_id)
        self.assertTrue(len(resp) > 0)
        self.assertTrue(any("Corrected spelling" in t['description'] for t in thoughts))

if __name__ == '__main__':
    unittest.main()
