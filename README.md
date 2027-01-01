# GENZCLOUD Status Badge

**Build. Deploy. Ship.** | Developer Beta | v0.1.0

Generate a compact static SVG badge showing the **last observed deployment status**. It is intended for a GitHub README, not a public live-status endpoint or an uptime monitor.

![GENZCLOUD status badge with no observations](examples/unobserved.svg)

[GENZCLOUD](https://genzcloud.site/) · [Developer Docs](https://docs.genzcloud.site/) · [CLI](https://github.com/genzcloud-dev/genzcloud-cli) · [JavaScript SDK](https://github.com/genzcloud-dev/genzcloud-sdk-js) · [API spec](https://github.com/genzcloud-dev/genzcloud-api-spec)

The example above is deliberately unobserved: no deployment has been checked. Real badges display a specific observed UTC timestamp and source. A deployment state of live is not a guarantee the site is still reachable; a badge may become stale, and GitHub may cache its image.

## Install and preview

Requires Node.js 22.12+.

~~~sh
npm install -g https://github.com/genzcloud-dev/genzcloud-status-badge/archive/refs/heads/main.tar.gz
genzcloud-status-badge --help
genzcloud-status-badge init --output status.svg
~~~

This package is distributed via GitHub, not the npm registry. The initial badge says Unknown (no observation). It sends no network requests.

## Option A · explicitly refresh from the real API

Use an authorized **scoped GENZCLOUD CLI-issued API session** from your secure environment or authorized issuer. Hosted Developer Beta does not accept ordinary browser bearer tokens or GitHub PATs for the public machine route. CLI device authorization must be completed by the account owner; CAPTCHA and 2FA still apply. Scoped sessions expire, currently after up to 12 hours. This utility does not sign in, read the CLI's saved session, extract cookies, store credentials or mint tokens.

Provide `GENZCLOUD_TOKEN` in the secure process environment, never as a command argument. Set your own project and deployment UUIDs in private environment variables. When you intentionally want a new observation and already know the hosting is available:

~~~sh
genzcloud-status-badge check --project "$PROJECT_UUID" --deployment "$DEPLOYMENT_UUID" --output status.svg
~~~

PowerShell:

~~~powershell
genzcloud-status-badge check --project $env:PROJECT_UUID --deployment $env:DEPLOYMENT_UUID --output status.svg
~~~

This performs one authenticated GET against the official deployment detail API. There are no retries, polling, implicit health checks or redirects. Do not run it when hosting is idle, paused, in cooldown or when a check would wake an instance. The API response must match the requested deployment ID. The badge is marked "Authorized API" and the time of observation in UTC. If the request fails, the previous badge remains unchanged rather than incorrectly reporting a failed deployment.

## Option B · use an already obtained workflow result (no network)

Pass JSON from a trusted, successful, explicitly triggered deployment/status workflow. The input can be the direct official CLI status JSON, an SDK getDeployment result or a deployment-detail envelope. Do not use stale or untrusted JSON, a manually fabricated response, or an old deployment's creation time as the observation time. Capture the actual time the workflow obtained its status response. The resulting badge explicitly says "Workflow result (provided)" because the utility cannot independently verify a local JSON observation.

For example, if an already-running trusted workflow holds its recorded result in a private shell variable and its actual observation timestamp in UTC:

~~~sh
printf '%s' "$DEPLOYMENT_RESULT" | genzcloud-status-badge from-result --input - --observed-at "$OBSERVED_AT_UTC" --output status.svg
~~~

Or use a private result file:

~~~sh
genzcloud-status-badge from-result --input ./deployment.result.json --observed-at "$OBSERVED_AT_UTC" --output status.svg
~~~

This mode never contacts GENZCLOUD. Keep raw JSON, logs, project/deployment IDs and tokens out of your public repository; commit only the generated SVG after reviewing it. The utility exports only a normalized status, an observation timestamp and a fixed source label. It does not publish the raw JSON or private IDs.

## Add the badge to a GitHub README

Copy the reviewed `status.svg` into the desired public repository, then add:

~~~md
![GENZCLOUD deployment status — last observed](./status.svg)
~~~

If hosting is unavailable, leave the badge unchanged; its visible timestamp tells readers how old the observation is. You can use `init` to explicitly replace a badge with an unknown/no-observation state if you no longer have reliable records.

### Refresh responsibly

No active GitHub Actions workflow is included. You may run the command manually or add it to an existing, trusted deployment workflow **after** that workflow already has a verified result, using Option B, then inspect or upload the SVG as an artifact. Do not create a scheduled monitoring job or an automatic public Git push with this tool. Do not put a temporary CLI credential in a persistent workflow or repository setting as if it were a permanent API key.

## Status mapping

| API deployment state | Badge |
| --- | --- |
| live | LIVE |
| queued, building, deploying | QUEUED, BUILDING, DEPLOYING |
| failed | FAILED |
| canceled | CANCELED |
| rolled_back | ROLLED BACK |
| stopped | STOPPED |
| unfamiliar or not observed | UNKNOWN |

Unknown strings are not echoed. A network error, expired session, or rate limit is not a deployment failure and does not update the badge.

## Library

```js
import { renderBadge, observeDeployment } from '@genzcloud-dev/status-badge';
const svg = renderBadge({ status: 'unknown', source: 'unobserved', observedAt: null });
// observeDeployment needs an explicit authorized session token and project/deployment IDs.
// It performs one read-only request, never retries, and returns only display-safe metadata.
```

Use this library in Node, not browser JavaScript. The badge is static and does not contain any scripts, remote images, queries, links, external fonts, project IDs, deployment IDs, URLs, tokens or logs.

## Development and contract

~~~sh
npm run check
npm test
npm pack --dry-run
~~~

Tests use the official public deployment state contract, local fixtures, and a loopback HTTP mock; they never contact production. An explicit local test mode labels its output "LOCAL TEST" and requires a separate `GENZCLOUD_LOCAL_TOKEN`, preventing accidental forwarding of the production token to an alternate origin.

GENZCLOUD is currently a Developer Beta for approved static/eligible React/Vite deployments. Server-side ownership, authorization, rate limits and browser verification remain in effect. There is no verified unauthenticated public deployment status endpoint.

No open-source license grant is implied by publication of this source.
