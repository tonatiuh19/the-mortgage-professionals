import * as Yup from "yup";
import { US_PHONE_ERROR, isValidOptionalUsPhone } from "@shared/phone";

/** Yup rule for every public form: optional, but a valid US number if filled. */
export const optionalUsPhoneSchema = Yup.string()
  .trim()
  .test("us-phone", US_PHONE_ERROR, (value) => isValidOptionalUsPhone(value));
