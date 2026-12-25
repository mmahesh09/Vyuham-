"""Free, offline checks: a scripted model stands in for OpenAI. Run: python test_analyst.py"""

import json
import unittest
from pathlib import Path

from agents import ModelResponse, Usage
from agents.models.interface import Model
from openai.types.responses import ResponseFunctionToolCall, ResponseOutputMessage, ResponseOutputText

import analyst

SAMPLE = str(Path(__file__).with_name("sample_orders.csv"))


def call(name, **args):
    return ResponseFunctionToolCall(type="function_call", call_id=f"c{len(str(args))}", name=name, arguments=json.dumps(args))


def say(text):
    return ResponseOutputMessage(id="m", type="message", role="assistant", status="completed",
                                 content=[ResponseOutputText(type="output_text", text=text, annotations=[])])


class Scripted(Model):
    def __init__(self, *steps):
        self.steps, self.seen = list(steps), []

    async def get_response(self, system_instructions, input, *args, **kwargs):
        self.seen.append(json.dumps(input, default=str))
        return ModelResponse(output=[self.steps.pop(0)], usage=Usage(requests=1), response_id=None)

    def stream_response(self, *args, **kwargs):
        raise NotImplementedError


class Tests(unittest.TestCase):
    def setUp(self):
        self.data = analyst.load([SAMPLE])

    def test_answers_with_the_query_that_ran(self):
        sql = "SELECT count(*) AS n FROM sample_orders"
        model = Scripted(call("list_tables"), call("run_sql", sql=sql), say("There are 200 orders."))
        result = analyst.ask(self.data, "How many orders?", [], model)
        self.assertEqual(result.final_output, "There are 200 orders.")
        self.assertEqual([(r["sql"], r["rows"]) for r in self.data.ran], [(sql, [[200]])])
        self.assertIn("ordered_at", model.seen[1])
        self.assertIn("200", model.seen[2])

    def test_a_failed_query_goes_back_to_the_model(self):
        model = Scripted(call("run_sql", sql="SELECT nope FROM sample_orders"), say("No such column."))
        analyst.ask(self.data, "?", [], model)
        self.assertIn("error", model.seen[1])
        self.assertEqual(self.data.ran, [])

    def test_a_loop_is_stopped(self):
        model = Scripted(*[call("list_tables") for _ in range(20)])
        with self.assertRaises(analyst.AgentsException):
            analyst.ask(self.data, "?", [], model)
        self.assertEqual(len(model.seen), analyst.MAX_TURNS)

    def test_only_one_select_is_allowed(self):
        for sql in ("DROP TABLE sample_orders", "DELETE FROM sample_orders", "SELECT 1; SELECT 2", "SET threads = 1", "",
                    "COPY sample_orders TO 'out.csv'", "ATTACH 'x.db'", "INSTALL httpfs"):
            with self.subTest(sql), self.assertRaises((ValueError, analyst.duckdb.Error)):
                analyst.query(self.data, sql)
        self.assertFalse(Path("out.csv").exists() or Path("x.db").exists())

    def test_files_and_network_are_out_of_reach(self):
        for source in (f"read_text('{SAMPLE}')", f"'{SAMPLE}'", "read_csv('https://example.com/a.csv')", "glob('*')"):
            with self.subTest(source), self.assertRaises(analyst.duckdb.Error):
                analyst.query(self.data, f"SELECT * FROM {source}")

    def test_results_are_capped_and_slow_queries_stop(self):
        r = analyst.query(self.data, "SELECT * FROM sample_orders")
        self.assertEqual((len(r["rows"]), r["more_rows_not_shown"]), (50, True))
        json.dumps(r)
        limit, analyst.QUERY_SECONDS = analyst.QUERY_SECONDS, 1
        try:
            with self.assertRaisesRegex(ValueError, "longer than"):
                analyst.query(self.data, "SELECT sum(a.range * b.range) FROM range(10000000) a, range(1000000) b")
        finally:
            analyst.QUERY_SECONDS = limit


if __name__ == "__main__":
    unittest.main()
