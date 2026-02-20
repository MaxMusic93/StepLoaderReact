// src/App.jsx
import React, { useState } from "react";
import StepViewer from "./StepViewer";

export default function App() {
  const [source, setSource] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  return (
    <div style={{ width: "100%", height: "100vh", background: "#181a1f" }}>
      {/* Loading indicator from StepViewer */}
      {isLoading && (
        <div
          style={{
            position: "absolute",
            top: 15,
            right: 15,
            padding: "8px 14px",
            background: "#333",
            color: "#fff",
            borderRadius: 6,
            zIndex: 20,
          }}
        >
          Loading STEP file…
        </div>
      )}

      {/* Example control: a button that loads from a stored Base64 or file */}
      <div
        style={{
          position: "absolute",
          top: 60,
          right: 15,
          zIndex: 20,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <button
          onClick={() => setSource(null)}
          style={{ padding: "8px 12px", background: "#444", color: "white" }}
        >
          Clear Viewer
        </button>

        {/* Example: load a STEP URL programmatically */}
        <button
          onClick={() => setSource("/models/example.step")}
          style={{ padding: "8px 12px", background: "#444", color: "white" }}
        >
          Load Example Model (URL)
        </button>
      </div>

      {/* STEP VIEWER */}
      <StepViewer
        source={source} // file / base64 / URL
        onStateChange={({ isLoading, loaded }) => {
          setIsLoading(isLoading);
          setLoaded(loaded);
        }}
        onError={(err) => console.error("Viewer error:", err)}
      />
    </div>
  );
}
