import { siteConfig } from "@/lib/site-config";

const tokens = {
  "{{businessName}}": siteConfig.business.name,
  "{{representative}}": siteConfig.business.representative,
  "{{registrationNumber}}": siteConfig.business.registrationNumber,
  "{{mailOrderNumber}}": siteConfig.business.mailOrderNumber,
  "{{address}}": siteConfig.business.address,
  "{{returnAddress}}": siteConfig.business.returnAddress,
  "{{phone}}": siteConfig.phone,
  "{{privacyOfficer}}": siteConfig.business.privacyOfficer,
  "{{privacyEmail}}": siteConfig.business.privacyEmail,
} as const;

export function applyBusinessInfo(source: string) {
  let filled = source;
  for (const [token, value] of Object.entries(tokens)) {
    filled = filled.replaceAll(token, value);
  }
  if (filled.includes("{{")) {
    throw new Error("A legal document still has an unfilled business token.");
  }
  return filled;
}
