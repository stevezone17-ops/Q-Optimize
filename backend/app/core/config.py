"""Configuration management using Pydantic Settings."""

from typing import List, Union
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    APP_ENV: str = "development"
    PROJECT_NAME: str = "Q-Optimize API"
    VERSION: str = "1.0.0"
    API_V1_PREFIX: str = "/api/v1"
    DEBUG: bool = True

    # MongoDB persistence
    MONGODB_URI: str = "mongodb://localhost:27017"
    MONGODB_DATABASE: str = "q_optimize"

    # Security
    JWT_SECRET_KEY: str = "insecure_dev_secret_replace_in_production"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    PASSWORD_RESET_EXPIRE_MINUTES: int = 15

    # Resource Guard & Concurrency
    MEMORY_SAFETY_THRESHOLD_PERCENT: float = 99.0
    ENABLE_RESOURCE_GUARD: bool = True
    MAX_CONCURRENT_SIMULATIONS: int = 4
    MAX_CONCURRENT_CLASSICAL_JOBS: int = 8
    MAX_CONCURRENT_USER_JOBS: int = 3

    # Configurable Rate Limiting (requests per window)
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_WINDOW_SECONDS: float = 60.0
    RATE_LIMIT_HEALTH_PER_MIN: int = 600
    RATE_LIMIT_DOCS_PER_MIN: int = 600
    RATE_LIMIT_PROBLEMS_PER_MIN: int = 240
    RATE_LIMIT_FORMULATIONS_PER_MIN: int = 180
    RATE_LIMIT_CLASSICAL_PER_MIN: int = 60
    RATE_LIMIT_QUANTUM_PER_MIN: int = 45
    RATE_LIMIT_EXPERIMENTS_PER_MIN: int = 45
    RATE_LIMIT_AUTH_PER_MIN: int = 20
    RATE_LIMIT_GENERAL_PER_MIN: int = 300

    # Default Admin Seed
    DEFAULT_ADMIN_EMAIL: str = "admin@q-optimize.io"
    DEFAULT_ADMIN_USERNAME: str = "admin"
    DEFAULT_ADMIN_PASSWORD: str = "Admin@QOptimize2026!"

    # CORS configuration
    FRONTEND_ORIGIN: Union[str, List[str]] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:5175",
        "http://127.0.0.1:5175",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

    @field_validator("FRONTEND_ORIGIN", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, list):
            return v
        return ["http://localhost:5173"]

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        if self.APP_ENV.lower() == "production":
            if self.DEBUG:
                raise ValueError("DEBUG mode must be disabled (False) in production.")
            if (
                not self.JWT_SECRET_KEY
                or self.JWT_SECRET_KEY == "insecure_dev_secret_replace_in_production"
                or len(self.JWT_SECRET_KEY) < 32
            ):
                raise ValueError(
                    "JWT_SECRET_KEY must be a cryptographically strong secret (minimum 32 characters) in production."
                )
        return self


settings = Settings()
