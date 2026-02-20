// src/StepLoader.js
import * as THREE from "three";
import occtFactory from "occt-import-js";

// Ask Vite to emit final URLs for the JS glue and WASM
import occtJsUrl from "occt-import-js/dist/occt-import-js.js?url";
import occtWasmUrl from "occt-import-js/dist/occt-import-js.wasm?url";

/**
 * Normalizes various input types to Uint8Array for OCCT:
 * - Base64 string (optionally with whitespace)
 * - ArrayBuffer / Uint8Array
 * - File / Blob
 * - URL string (http/https or relative) -> fetched as ArrayBuffer
 */
async function toUint8Array(input) {
  // Already a typed array?
  if (input instanceof Uint8Array) return input;

  // ArrayBuffer?
  if (input instanceof ArrayBuffer) return new Uint8Array(input);

  // File/Blob?
  if (typeof Blob !== "undefined" && input instanceof Blob) {
    const buf = await input.arrayBuffer();
    return new Uint8Array(buf);
  }

  // String? Could be Base64 or a URL
  if (typeof input === "string") {
    const trimmed = input.trim();

    // Heuristic: if it includes 'http(s)://' or looks like a relative path with an extension, fetch it
    const looksLikeUrl =
      /^https?:\/\//i.test(trimmed) ||
      // relative file like '/models/part.step' or 'assets/thing.stp'
      /[./].*\.(stp|step)$/i.test(trimmed);

    if (looksLikeUrl) {
      const res = await fetch(trimmed);
      if (!res.ok) throw new Error(`Failed to fetch STEP: ${res.status} ${res.statusText}`);
      const buf = await res.arrayBuffer();
      return new Uint8Array(buf);
    }

    // Otherwise treat as Base64 (allow whitespace)
    const base64Like = /^[A-Za-z0-9+/=\s]+$/.test(trimmed);
    if (!base64Like) {
      throw new Error("String input is neither a URL nor Base64 STEP data.");
    }
    const binary = atob(trimmed.replace(/\s/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  throw new Error(
    "Unsupported STEP input type. Provide Base64 string, URL string, ArrayBuffer/Uint8Array, or File/Blob."
  );
}

export async function LoadStep(input) {
  const root = new THREE.Group();

  const occt = await occtFactory({
    locateFile: (path) => {
      if (path.endsWith(".wasm")) return occtWasmUrl;
      if (path.endsWith(".js")) return occtJsUrl;
      return path;
    },
  });

  // Normalize input to Uint8Array
  const buffer = await toUint8Array(input);

  // Parse with OCCT
  const result = occt.ReadStepFile(buffer);

  // Build meshes
  for (const mesh of result.meshes) {
    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(mesh.attributes.position.array, 3),
    );

    if (mesh.attributes.normal) {
      geometry.setAttribute(
        "normal",
        new THREE.Float32BufferAttribute(mesh.attributes.normal.array, 3),
      );
    }

    const indexArray =
      mesh.index.array.length > 65535
        ? Uint32Array.from(mesh.index.array)
        : Uint16Array.from(mesh.index.array);

    geometry.setIndex(new THREE.BufferAttribute(indexArray, 1));

    const material = new THREE.MeshStandardMaterial({
      color: mesh.color
        ? new THREE.Color(...mesh.color)
        : new THREE.Color(0xcccccc),
      metalness: 0.1,
      roughness: 0.4,
    });

    const threeMesh = new THREE.Mesh(geometry, material);
    threeMesh.castShadow = true;
    threeMesh.receiveShadow = true;

    root.add(threeMesh);
  }

  return root;
}