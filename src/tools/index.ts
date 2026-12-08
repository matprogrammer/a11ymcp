import { auditPage } from "./auditPage.js";
import { auditSite } from "./auditSite.js";
import { checkContrast } from "./checkContrast.js";
import { checkFlow } from "./checkFlow.js";
import { checkPalette } from "./checkPalette.js";
import { checkVisual } from "./checkVisual.js";
import { keyboardWalk } from "./keyboardWalk.js";
import { screenReader } from "./screenReader.js";

export const TOOLS = [
  auditPage,
  keyboardWalk,
  screenReader,
  checkVisual,
  checkFlow,
  auditSite,
  checkContrast,
  checkPalette,
];
