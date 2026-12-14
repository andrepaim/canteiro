// Load before domain schemas so Zod never attempts code generation under the browser CSP.
import { z } from "zod";

z.config({ jitless: true });
