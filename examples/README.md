# Badge and Discord examples

The checked-in unobserved.svg and unobserved.discord.json are generated with:

~~~sh
node cli.mjs init --output examples/unobserved.svg --discord-json examples/unobserved.discord.json
~~~

Both deliberately make no real status claim and send no API or webhook request. The SVG embeds the original official blue GENZCLOUD cloud/G symbol from the public branding asset, transparently cropped and scaled to 128×80 PNG. No external image is loaded.

The JSON is a safe illustrative Discord embed payload with mentions disabled. It's not an executed webhook request. The CLI refuses to send an unobserved fixture or local-test observation.

In your own trusted workflow, update the badge or export the embed after already obtaining an authorized JSON result. Keep the result private, pass the actual UTC observation time, inspect generated SVG/JSON and optionally attach them as workflow artifacts. To send a real Discord notification you must explicitly invoke --send-discord with the official URL supplied privately in GENZCLOUD_DISCORD_WEBHOOK_URL.

No periodic workflow, automatic webhook send, or automated Git push is provided.
