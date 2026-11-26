/** An error that is safe to show to API clients: `message` never contains internals. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** A data provider failed, timed out or returned something we could not use. */
export class UpstreamError extends AppError {
  constructor(message = 'The air-quality data service is unavailable. Please try again shortly.') {
    super(message, 502, 'upstream_unavailable');
    this.name = 'UpstreamError';
  }
}
