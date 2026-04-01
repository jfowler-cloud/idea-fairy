"""Lambda handler for the Idea Enrichment agent."""
import logging
from typing import Any
from agent import make_agent
from tools import get_leadership_context, save_enriched_idea

logger = logging.getLogger()
logger.setLevel(logging.INFO)


def handler(event: dict, context: Any) -> dict:
    idea_id = event.get('ideaId', '')
    raw_pain_point = event.get('rawPainPoint', '')

    if not idea_id or not raw_pain_point:
        logger.error("Missing ideaId or rawPainPoint in event: %s", event)
        return {'statusCode': 400, 'error': 'Missing ideaId or rawPainPoint'}

    logger.info("Enriching idea %s", idea_id)

    agent = make_agent([get_leadership_context, save_enriched_idea])
    response = agent(
        f"Enrich this idea (ID: {idea_id}).\n\nRaw pain point:\n{raw_pain_point}"
    )

    logger.info("Enrichment complete for idea %s", idea_id)
    return {'statusCode': 200, 'ideaId': idea_id, 'body': str(response)}
