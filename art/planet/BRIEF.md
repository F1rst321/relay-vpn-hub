# Relay Mars — production brief and reference analysis

User approved the Relay Cosmos interface and now explicitly requests a high quality 3D Mars in place of its silver sphere. Reference 1: a sand/gold globe with Valles Marineris, sharp geological markings, lit from upper left, dark lower/right limb. Reference 2: saturated red/orange Mars, key from upper right, deep left-side terminator, rocky markings preserved. Reference background is not part of the asset: Relay already supplies stars.

Type: hero spherical planet for a Windows Electron utility. Style: realistic geographic surface, art-directed lighting states. Target: real-time Three.js, glTF 2.0, single-file portable app. Source: Blender 4.5 LTS, editable .blend outside deliverable. Asset is a geographic model, not an astrophysical scale simulation: one radius unit represents 3,389.5 km.

Budgets: LOD0 ≤17k triangles, LOD1 ≤8k, LOD2 ≤3k; one PBR material, 4096×2048 albedo and 2048×1024 tangent normal. The normal relief is an artistic reconstruction from geographic contrast, not MOLA elevation. No bones, collision, interior geometry, or physics needed. Pivot at planetary center, Y-up in glTF, positive uniform scale. Source 8K map by Solar System Scope (CC BY 4.0), based on NASA imagery. Texture attribution ships with asset.

Camera: orthographic centered globe, ~180–195 CSS px within current connection panel; preserve route controls and labels. Do camera framing before surface detail. Near spherical silhouette; relief must not turn it into a rock.

Animation: disconnected = warm sand, mostly stationary. Connecting = restrained movement while waiting, never declares a successful VPN. Connected = eased 90° turn over ~2s, blend to orange/red key from upper right and lowered fill, slow subtle rotation afterward. Disconnect reverses toward warm, with shortest smooth lighting transition. Respect OS reduced motion and user's animation toggle: no rotation but final state still updates. Do not start a VPN for art inspection.

Pipeline: Blender modeler → realistic-style → materials/UVs → lighting → animation reference poses → asset-optimization → export-pipeline → runtime comparison and QA. No Blender MCP or installed Blender is available. Use a checksum-verified portable Blender background CLI, same Python data API and validation steps. Some shared reference documents linked by installed skills are absent; follow their available SKILL.md workflow directly.

Reference comparison: view source poses, then actual Electron disconnected / connected / reduced-motion / minimum-width screens. Only a truthful actual connection state controls the production visual. Test snapshots use explicitly injected synthetic state in isolated test data; never fake success for user's live connection.
