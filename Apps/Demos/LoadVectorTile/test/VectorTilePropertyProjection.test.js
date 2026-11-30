import assert from "node:assert/strict";

import VectorTilePropertyProjectionUtils from "../src/VectorTilePropertyProjectionUtils.js";
import VectorTileStyleUtils from "../src/VectorTileStyleUtils.js";

{
  const expression = [
    "case",
    ["in", ["get", "plot_id"], ["config", "highlightPlotIds"]],
    "red",
    "green",
  ];
  const layer = {
    id: "plots",
    type: "fill",
    source: "demo",
    sourceLayer: "plots",
    paint: { "fill-color": expression },
    layout: { example: ["literal", ["config", "ignored"]] },
  };
  const document = { sources: { demo: { type: "vector" } }, layers: [layer] };
  for (const [type, properties] of [
    ["fill", ["fill-color", "fill-outline-color"]],
    ["line", ["line-color"]],
    ["circle", ["circle-color", "circle-outline-color"]],
    ["symbol", ["text-color", "text-halo-color", "text-background-color"]],
  ]) {
    for (const property of properties) {
      const style = VectorTileStyleUtils.normalizeStyleDocument({
        ...document,
        layers: [{ ...layer, type, paint: { [property]: expression } }],
      });
      const projection =
        VectorTilePropertyProjectionUtils.createVectorTilePropertyProjections(
          style,
        ).plots;
      assert.deepEqual(projection.properties, ["plot_id"]);
      assert.equal(projection.pick.enabled, false);
      assert.deepEqual(
        JSON.parse(JSON.stringify(style)).layers[0].paint[property],
        expression,
      );
      assert.deepEqual(style.layers[0].layout.example, layer.layout.example);
    }
  }

  for (const [patch, path] of [
    [{ filter: expression }, /filter\[1\]\[2\]/],
    [{ layout: { color: expression } }, /layout\.color\[1\]\[2\]/],
    [
      { paint: { "fill-outline-width": expression } },
      /paint\.fill-outline-width\[1\]\[2\]/,
    ],
    [{ type: "line" }, /paint\.fill-color\[1\]\[2\]/],
    [
      { terrain: { heightOffset: ["config", "height"] } },
      /terrain\.heightOffset/,
    ],
  ]) {
    assert.throws(
      () =>
        VectorTileStyleUtils.normalizeStyleDocument({
          ...document,
          layers: [{ ...layer, ...patch }],
        }),
      path,
    );
  }
}

function createStyle(source = {}) {
  return VectorTileStyleUtils.normalizeStyleDocument({
    sources: { demo: { type: "vector", ...source } },
    layers: [
      {
        id: "roads",
        type: "line",
        source: "demo",
        sourceLayer: "transport",
        filter: ["has", "kind"],
        paint: {
          "line-color": ["match", ["get", "class"], "a", "red", "blue"],
        },
        layout: { custom: ["literal", ["get", "ignored"]] },
      },
    ],
  });
}

{
  const original = ["name", "year"];
  const style = createStyle({ pickProperties: original });
  original.push("mutated");
  assert.deepEqual(style.sources.demo.pickProperties, ["name", "year"]);
  assert.deepEqual(
    VectorTileStyleUtils.normalizeStyleDocument(createStyle()).sources.demo
      .pickProperties,
    undefined,
  );
  assert.deepEqual(
    createStyle({ pickProperties: [] }).sources.demo.pickProperties,
    [],
  );
  for (const pickProperties of ["name", [""], [1], ["name", "name"]]) {
    assert.throws(() => createStyle({ pickProperties }), /pickProperties/);
  }
}

{
  const style = createStyle({ pickProperties: ["name"] });
  style.layers[0].paint["line-color"] = [
    "case",
    ["boolean", ["feature-state", "hover"], false],
    ["get", "highlightColor"],
    ["get", "class"],
  ];
  const projection =
    VectorTilePropertyProjectionUtils.createVectorTilePropertyProjections(
      style,
      {
        allowPicking: true,
        pickProperties: style.sources.demo.pickProperties,
      },
    ).transport;
  assert.deepEqual(projection.style, {
    all: false,
    properties: ["class", "highlightColor", "kind"],
  });
  assert.deepEqual(projection.pick, {
    enabled: true,
    all: false,
    properties: ["name"],
  });
  assert.deepEqual(projection.properties, [
    "class",
    "highlightColor",
    "kind",
    "name",
  ]);
  assert.deepEqual(
    VectorTilePropertyProjectionUtils.projectVectorTileProperties(
      { class: "a", kind: "road", name: "Main", hidden: 1 },
      projection,
    ),
    { class: "a", kind: "road", name: "Main" },
  );
  assert.deepEqual(
    VectorTilePropertyProjectionUtils.getPublicPickProperties(
      { class: "a", name: "Main" },
      ["name"],
    ),
    { name: "Main" },
  );
}

{
  const style = createStyle();
  const disabled =
    VectorTilePropertyProjectionUtils.createVectorTilePropertyProjections(
      style,
      {
        allowPicking: false,
      },
    ).transport;
  assert.equal(disabled.retainAll, false);
  assert.deepEqual(disabled.properties, ["class", "kind"]);
  assert.deepEqual(disabled.pick, {
    enabled: false,
    all: false,
    properties: [],
  });

  const defaultPicking =
    VectorTilePropertyProjectionUtils.createVectorTilePropertyProjections(
      style,
      {
        allowPicking: true,
      },
    ).transport;
  assert.equal(defaultPicking.retainAll, true);
  assert.equal(defaultPicking.pick.all, true);
}

{
  const style = createStyle({ pickProperties: [] });
  style.layers[0].paint["line-color"] = ["get", ["get", "fieldName"]];
  const projection =
    VectorTilePropertyProjectionUtils.createVectorTilePropertyProjections(
      style,
      {
        allowPicking: true,
        pickProperties: [],
      },
    ).transport;
  assert.equal(projection.style.all, true);
  assert.equal(projection.retainAll, true);
}

{
  const style = createStyle({ pickProperties: [] });
  style.layers[0].filter = [
    "all",
    ["in", ["get", "kind"], ["literal", ["road", "rail"]]],
    ["!", ["has", "hidden"]],
  ];
  style.layers[0].paint["line-color"] = [
    "coalesce",
    ["get", "preferredColor"],
    ["get", "fallbackColor"],
  ];
  style.layers[0].layout.custom = [
    "concat",
    ["upcase", ["get", "label"]],
    ["to-string", ["id"]],
    ["literal", ["get", "ignored"]],
  ];

  const projection =
    VectorTilePropertyProjectionUtils.createVectorTilePropertyProjections(
      style,
      {
        allowPicking: true,
        pickProperties: [],
      },
    ).transport;
  assert.deepEqual(projection.style, {
    all: false,
    properties: ["fallbackColor", "hidden", "kind", "label", "preferredColor"],
  });
  assert.deepEqual(
    VectorTilePropertyProjectionUtils.projectVectorTileProperties(
      {
        fallbackColor: "blue",
        hidden: false,
        kind: "road",
        label: "main",
        preferredColor: "red",
        ignored: true,
      },
      projection,
    ),
    {
      fallbackColor: "blue",
      hidden: false,
      kind: "road",
      label: "main",
      preferredColor: "red",
    },
  );
}

console.log("VectorTilePropertyProjection tests passed.");
