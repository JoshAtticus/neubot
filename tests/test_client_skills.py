import unittest
import json
from backend.app import create_app
from backend.core.semantic_parser import SemanticParser
from backend.core.session import clear_conversation_session, get_conversation_session

class TestClientSkills(unittest.TestCase):
    def setUp(self):
        self.app = create_app()
        self.client = self.app.test_client()
        self.parser = SemanticParser()
        clear_conversation_session("test-session")

    def test_validation_clash_with_builtin_tool(self):
        # Trigger 'weather' should clash with built-in weather tool
        clashing_skills = [
            {
                "name": "custom_weather",
                "triggers": ["what is the weather in Seattle"],
                "parameters": []
            }
        ]
        err = self.parser.validate_client_skills(clashing_skills)
        self.assertIsNotNone(err)
        self.assertIn("clashes with built-in neubot tool", err)

    def test_validation_clash_with_greeting(self):
        clashing_skills = [
            {
                "name": "custom_greeting",
                "triggers": ["hello"],
                "parameters": []
            }
        ]
        err = self.parser.validate_client_skills(clashing_skills)
        self.assertIsNotNone(err)
        self.assertIn("clashes with", err)

    def test_validation_invalid_regex(self):
        invalid_regex_skills = [
            {
                "name": "set_timer",
                "triggers": ["set a timer"],
                "parameters": [
                    {
                        "name": "duration",
                        "extract_regex": "[unclosed bracket"
                    }
                ]
            }
        ]
        err = self.parser.validate_client_skills(invalid_regex_skills)
        self.assertIsNotNone(err)
        self.assertIn("invalid regex pattern", err)

    def test_register_and_execute_client_skill(self):
        valid_skills = [
            {
                "name": "set_timer",
                "triggers": ["set a timer for", "set timer for"],
                "parameters": [
                    {
                        "name": "duration",
                        "extract_regex": r"\b(\d+\s*(?:minutes?|seconds?|hours?))\b"
                    }
                ],
                "response_template": "Setting a timer for {duration} on your device."
            }
        ]

        # Register via endpoint
        res = self.client.post("/api/session/skills", json={
            "session_id": "test-session",
            "skills": valid_skills
        })
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertTrue(data.get("success"))
        self.assertEqual(data.get("registered_skills_count"), 1)

        # Query via endpoint
        res_query = self.client.post("/api/query", json={
            "session_id": "test-session",
            "query": "Please set a timer for 10 minutes"
        })
        self.assertEqual(res_query.status_code, 200)
        qdata = res_query.get_json()

        self.assertIn("Setting a timer for 10 minutes on your device.", qdata.get("response"))
        widgets = qdata.get("widgets", [])
        self.assertEqual(len(widgets), 1)
        self.assertEqual(widgets[0]["type"], "client_command")
        self.assertEqual(widgets[0]["data"]["command"], "set_timer")
        self.assertEqual(widgets[0]["data"]["parameters"]["duration"], "10 minutes")

    def test_spellcheck_does_not_change_color_red(self):
        corrected = self.parser._spell_check_query("Set the accent lights to red")
        self.assertEqual(corrected, "Set the accent lights to red")

    def test_identifies_homeassistant_for_make_lights_red_query(self):
        query = "Make the accent lights red"
        tools = self.parser._identify_tools(query.split(), query)
        self.assertIn("homeassistant", tools)

    def test_identifies_homeassistant_for_tv_state_query(self):
        query = "Is the living room TV on"
        tools = self.parser._identify_tools(query.split(), query)
        self.assertIn("homeassistant", tools)

if __name__ == "__main__":
    unittest.main()
