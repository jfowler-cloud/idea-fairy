"""Central application configuration. All values overridable via environment variables."""
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Literal
from pathlib import Path


class AppConfig(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).parent.parent.parent / ".env"),
        extra="ignore",
    )

    # Deployment
    deployment_tier: Literal["testing", "optimized", "premium"] = "testing"
    aws_region: str = "us-east-1"

    # DynamoDB tables
    ideas_table: str = "IF-Ideas"
    leadership_context_table: str = "IF-LeadershipContext"
    idea_comments_table: str = "IF-IdeaComments"
    scoring_history_table: str = "IF-ScoringHistory"

    # SES
    ses_from_email: str = "noreply@ideafairy.dev"

    # Models (set by CDK as env vars)
    enrichment_model: str = "us.anthropic.claude-haiku-4-5-20251001-v1:0"
    prioritization_model: str = "us.anthropic.claude-haiku-4-5-20251001-v1:0"

    # Bedrock
    bedrock_max_tokens: int = 8192
    bedrock_temperature: float = 0.3

    # Request limits
    max_description_length: int = 2000
    cooldown_minutes: int = 5


app_config = AppConfig()
