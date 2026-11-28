export class ImageProcessorError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidImageError extends ImageProcessorError {
  constructor(message: string) {
    super(message, 'INVALID_IMAGE', 400);
  }
}

export class ProcessorBusyError extends ImageProcessorError {
  constructor(message: string) {
    super(message, 'PROCESSOR_BUSY', 503);
  }
}
