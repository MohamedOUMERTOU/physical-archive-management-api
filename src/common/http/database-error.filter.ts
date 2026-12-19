import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from "@nestjs/common";

/** Turns Postgres constraint errors into clear HTTP answers instead of 500s. */
@Catch()
export class DatabaseErrorFilter implements ExceptionFilter {
  private readonly log = new Logger("Errors");

  catch(err: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (err instanceof HttpException) return res.status(err.getStatus()).json(err.getResponse());

    const pg = err?.cause ?? err;
    switch (pg?.code) {
      case "23505": return res.status(409).json({ message: "Already exists", detail: pg.detail });
      case "23503": return res.status(400).json({ message: "Unknown reference", detail: pg.detail });
      case "22P02": return res.status(400).json({ message: "Invalid value", detail: pg.message });
    }
    this.log.error(err);
    return res.status(500).json({ message: "Internal error" });
  }
}
