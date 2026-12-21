import { TaggedError } from "../types/error.js";

export class LodgingNotFoundError extends TaggedError<"LodgingNotFoundError"> {
  constructor() { super("LodgingNotFoundError"); }
}
