# Badge example

The checked-in unobserved.svg was generated with:

~~~sh
node cli.mjs init --output examples/unobserved.svg
~~~

It deliberately makes no status claim and sends no API request. Use the real API or a trusted deployment workflow result only when you have an actual status observation.

In your own trusted workflow, update the badge after you already obtained an authorized JSON result. Keep the result private, pass the actual UTC observation time, inspect the generated SVG and optionally attach it as a workflow artifact. The tool never pushes changes automatically.

No periodic or scheduled workflow is provided.
