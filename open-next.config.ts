import { defineCloudflareConfig } from "@opennextjs/cloudflare"

// This slice uses dynamic rendering only: no remote cache or service activation.
export default defineCloudflareConfig({})
