# Security

Provider URLs are allowlisted HTTPS hosts. User input is bounded by the parser and never interpolated into SQL. API keys are passed only as request headers when configured and are not logged or committed. Errors returned to Telegram are generic provider failures unless they are user input validation errors.
