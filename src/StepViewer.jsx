// src/components/StepViewer.jsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, Environment, Html, Grid } from "@react-three/drei";
import { LoadStep } from "./StepLoader";

/**
 * Disposes geometries/materials for a loaded THREE object to avoid memory leaks.
 */
function disposeObject3D(object) {
  if (!object) return;
  object.traverse((child) => {
    if (child.isMesh) {
      if (child.geometry) child.geometry.dispose?.();
      const mat = child.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m && m.dispose && m.dispose());
      } else if (mat) {
        mat.dispose?.();
      }
    }
  });
}

/**
 * Fits the camera & controls to the given object when it changes.
 */
function FitOnLoad({ object, controlsRef, padding = 1.3 }) {
  const { camera } = useThree();

  useEffect(() => {
    if (!object) return;
    const bbox = new THREE.Box3().setFromObject(object);
    const size = bbox.getSize(new THREE.Vector3());
    const center = bbox.getCenter(new THREE.Vector3());

    const maxSize = Math.max(size.x, size.y, size.z);
    const fov = (camera.fov * Math.PI) / 180;
    let distance = maxSize / (2 * Math.tan(fov / 2)) * padding;

    // Guard against degenerate sizes
    if (!isFinite(distance) || distance <= 0) {
      distance = 10;
    }

    // Place camera on a nice diagonal looking at the model center
    const dir = new THREE.Vector3(1, 1, 1).normalize();
    camera.position.copy(center).add(dir.multiplyScalar(distance));

    camera.near = Math.max(distance / 100, 0.01);
    camera.far = Math.max(distance * 100, 1000);
    camera.updateProjectionMatrix();

    if (controlsRef?.current) {
      controlsRef.current.target.copy(center);
      controlsRef.current.update();
    }
  }, [object, camera, controlsRef]);

  return null;
}

/**
 * StepViewer Component
 *
 * Props:
 * - source?: File | Blob | Uint8Array | ArrayBuffer | string (URL or Base64)
 * - onStateChange?: ({ isLoading, loaded }) => void
 * - onLoading?: (isLoading: boolean) => void
 * - onLoaded?: (loaded: boolean) => void
 * - onLoad?: ({ root, bbox, meshCount }) => void
 * - onError?: (error: Error) => void
 * - autoRotate?: boolean
 * - fitOnLoad?: boolean
 * - showGrid?: boolean
 * - background?: string (CSS color)
 * - className?: string
 * - style?: React.CSSProperties
 *
 * Notes:
 * - You can programmatically pass `source` to auto-load.
 * - UI includes buttons: "Open STEP" and "Open Base64".
 */
export default function StepViewer({
  source,
  onStateChange,
  onLoading,
  onLoaded,
  onLoad,
  onError,
  autoRotate = false,
  fitOnLoad = true,
  showGrid = true,
  background = "#0f1115",
  className,
  style,
}) {
  const [isLoading, setIsLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sceneGroup, setSceneGroup] = useState(null);
  const [error, setError] = useState(null);

  const controlsRef = useRef();
  const containerRef = useRef(null);

  // File input refs for UI buttons
  const stepInputRef = useRef(null);
  const base64InputRef = useRef(null);

  // Track latest load request to avoid out-of-order updates
  const loadTokenRef = useRef(0);

  const emitState = useCallback(
    (next) => {
      const merged = {
        isLoading: next.isLoading ?? isLoading,
        loaded: next.loaded ?? loaded,
      };
      onStateChange?.(merged);
      if (next.isLoading !== undefined) onLoading?.(next.isLoading);
      if (next.loaded !== undefined) onLoaded?.(next.loaded);
    },
    [isLoading, loaded, onStateChange, onLoading, onLoaded]
  );

  const clearScene = useCallback(() => {
    if (sceneGroup) {
      disposeObject3D(sceneGroup);
      setSceneGroup(null);
    }
  }, [sceneGroup]);

  const loadFromSource = useCallback(
    async (input) => {
      const myToken = ++loadTokenRef.current;

      // Reset state
      setError(null);
      setLoaded(false);
      setIsLoading(true);
      emitState({ isLoading: true, loaded: false });

      try {
        // Free old model
        clearScene();

        // Load STEP to a THREE.Group
        const root = await LoadStep(input);

        // If another load started after this one, abort applying it.
        if (myToken !== loadTokenRef.current) {
          disposeObject3D(root);
          return;
        }

        // Optional: compute bbox and report
        const bbox = new THREE.Box3().setFromObject(root);
        let meshCount = 0;
        root.traverse((c) => c.isMesh && meshCount++);

        setSceneGroup(root);
        setLoaded(true);
        setIsLoading(false);
        emitState({ isLoading: false, loaded: true });
        onLoad?.({ root, bbox, meshCount });
      } catch (err) {
        console.error(err);
        setIsLoading(false);
        setLoaded(false);
        setError(err);
        emitState({ isLoading: false, loaded: false });
        onError?.(err);
      }
    },
    [clearScene, emitState, onLoad, onError]
  );

  // Auto-load when `source` prop changes
  useEffect(() => {
    if (source) {
      loadFromSource(source);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      clearScene();
    };
  }, [clearScene]);

  // UI handlers
  const onPickStep = useCallback((e) => {
    const file = e.target.files?.[0];
    if (file) loadFromSource(file);
    // reset value so same file can be selected again
    e.target.value = "";
  }, [loadFromSource]);

  const onPickBase64Txt = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      loadFromSource(text);
    };
    reader.onerror = () => {
      const err = new Error("Failed to read Base64 text file.");
      setError(err);
      onError?.(err);
    };
    reader.readAsText(file);
    e.target.value = "";
  }, [loadFromSource, onError]);

  // Optional: drag & drop support
  const onDrop = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer.files?.[0];
    if (file) {
      // Decide by extension if it's STEP or Base64 text
      if (/\.(stp|step)$/i.test(file.name)) {
        loadFromSource(file);
      } else if (/\.txt$/i.test(file.name)) {
        const reader = new FileReader();
        reader.onload = () => {
          const text = typeof reader.result === "string" ? reader.result : "";
          loadFromSource(text);
        };
        reader.readAsText(file);
      }
    }
  }, [loadFromSource]);

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // Helpful status text
  const statusText = useMemo(() => {
    if (isLoading) return "Loading STEP…";
    if (error) return "Load failed.";
    if (loaded && sceneGroup) return "Model loaded.";
    return "No model loaded.";
  }, [isLoading, error, loaded, sceneGroup]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", ...style }}
      onDrop={onDrop}
      onDragOver={onDragOver}
    >
      {/* Toolbar */}
      <div
        style={{
          position: "absolute",
          top: 8,
          left: 8,
          zIndex: 10,
          display: "flex",
          gap: 8,
          alignItems: "center",
        }}
      >
        <button
          type="button"
          onClick={() => stepInputRef.current?.click()}
          style={{ padding: "6px 10px", fontSize: 14 }}
        >
          Open STEP
        </button>
        <input
          ref={stepInputRef}
          type="file"
          accept=".stp,.step"
          onChange={onPickStep}
          hidden
        />

        <button
          type="button"
          onClick={() => base64InputRef.current?.click()}
          style={{ padding: "6px 10px", fontSize: 14 }}
        >
          Open Base64
        </button>
        <input
          ref={base64InputRef}
          type="file"
          accept=".txt"
          onChange={onPickBase64Txt}
          hidden
        />

        <span
          style={{
            padding: "4px 8px",
            background: "rgba(0,0,0,0.5)",
            color: "#ddd",
            borderRadius: 4,
            fontSize: 12,
          }}
        >
          {statusText}
        </span>
      </div>

      {/* Canvas */}
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [3, 3, 6], fov: 45, near: 0.1, far: 2000 }}
        gl={{ antialias: true }}
        style={{ background }}
      >
        {/* Controls */}
        <OrbitControls ref={controlsRef} makeDefault enableDamping dampingFactor={0.08} autoRotate={autoRotate} autoRotateSpeed={0.5} />

        {/* Lighting / environment */}
        <ambientLight intensity={0.5} />
        <directionalLight
          castShadow
          intensity={0.9}
          position={[5, 10, 5]}
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
        />
        <Environment preset="city" />

        {/* Optional grid */}
        {showGrid && (
          <Grid
            cellSize={0.25}
            cellThickness={0.75}
            sectionSize={2}
            sectionThickness={1.5}
            sectionColor={"#4d4d4d"}
            cellColor={"#2a2a2a"}
            infiniteGrid
            fadeDistance={30}
          />
        )}

        {/* Model */}
        {sceneGroup ? (
          <primitive object={sceneGroup} />
        ) : (
          <Html center style={{ color: "#bbb" }}>
            Drop a .stp/.step or Base64 .txt here, or use the buttons.
          </Html>
        )}

        {/* Fit camera when model changes */}
        {fitOnLoad && <FitOnLoad object={sceneGroup} controlsRef={controlsRef} />}
      </Canvas>

      {/* Inline error display (non-blocking) */}
      {error && (
        <div
          style={{
            position: "absolute",
            bottom: 8,
            left: 8,
            right: 8,
            zIndex: 10,
            background: "rgba(128,0,0,0.35)",
            color: "#ffdcdc",
            padding: "8px 10px",
            borderRadius: 6,
            fontSize: 12,
          }}
        >
          <strong>Error:</strong> {error.message}
        </div>
      )}
    </div>
  );
}
