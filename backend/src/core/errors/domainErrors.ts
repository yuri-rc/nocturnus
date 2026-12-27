export class DomainError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;
  public readonly payload?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number,
    options?: { code?: string; payload?: Record<string, unknown> },
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = options?.code;
    this.payload = options?.payload;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(message, 400, { code: "VALIDATION_ERROR", payload });
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = "Unauthorized", payload?: Record<string, unknown>) {
    super(message, 401, { code: "UNAUTHORIZED", payload });
  }
}

export class ForbiddenError extends DomainError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(message, 403, { code: "FORBIDDEN", payload });
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(message, 404, { code: "NOT_FOUND", payload });
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(message, 409, { code: "CONFLICT", payload });
  }
}

export class RangeNotSatisfiableError extends DomainError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(message, 416, { code: "RANGE_NOT_SATISFIABLE", payload });
  }
}

export class RateLimitError extends DomainError {
  public readonly retryAfterSec: number;

  constructor(retryAfterSec = 60, message = "RATE_LIMITED") {
    super(message, 429, {
      code: "RATE_LIMITED",
      payload: { error: "RATE_LIMITED", retryAfterSec },
    });
    this.retryAfterSec = retryAfterSec;
  }
}

export class BadGatewayError extends DomainError {
  constructor(message: string, payload?: Record<string, unknown>) {
    super(message, 502, { code: "BAD_GATEWAY", payload });
  }
}
