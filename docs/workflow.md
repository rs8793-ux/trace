# Trace workflow (agreed 2026-12-11, revised the same day)

One flow for every newly analyzed work. Nothing that costs a 3D generation runs without the user asking.

## 1. Upload → Analyze (automatic)
- Read the installation: title, summary, components (A# visible / B# likely hidden), room checks, lessons, build routes.
- Draw the whole installation's 2D exploded plate and locate the components on it.
- **No 3D for the installation here** (done 2026-12-11; it used to run automatically, ~$1.30).

## 2. The report: Photo · Exploded · 3D (the one view switcher, unchanged)
- **First visit** to a report opens on **Photo**. **Every later visit** opens on **Exploded** (the 2D drawing).
- **3D is generated only when the user asks.** Opening 3D (or the small button next to the Exploded view) for a work with no 3D yet shows a small prompt — "Generate 3D?" with the time it takes — and the parts' Tripo models are built only after the user clicks it. Nothing is built before.

## 3. Take a component apart (when the user clicks "Look inside", unchanged)
For the component opened (the others' finished builds are passed in, so a later one is made to match the main one):
1. **Look up references.** A robot arm → the arm library (`data/libraries/robot-arm-references.json`): pick the design that fits (PAROL6, Thor, BCN3D Moveo, …), or none.
2. **Plan the inside.** Draft + engineering review: every piece of *this* component, which real part goes where (motor, reducer, belt, bearing, sensor, board per joint), sizes, costs, fits, checks against the library.
3. **2D exploded view: the original look outside, the planned parts inside.** The reference image is the component as it appears in the work (its own picture / the photo), never the reference design's CAD. The prompt names the planned internal parts so each housing opens onto them.
4. Locate the pieces on the drawing (labels).
- Done 2026-12-11: the drawing no longer uses the reference CAD render.

## 4. Look inside a component (the user opens it)
- **Understand tab:** description, then "What I found inside": every piece with its kind (motor, sensor, controller, bearing, belt drive, tool, structure), what exactly it is (model, specs), what it does, what is inside it, what the real one likely is, why it is there.
- **Build tab:** the build (goal, based on, also needs, total), checks, the parts list (print / buy / cut, how it fits, how to check), and the user's choices:
  - **Build in 3D** — two options when the component is based on a library design with CAD:
    - *Reference design* (free, exact geometry, but the reference's look, e.g. PAROL6, Thor or BCN3D Moveo).
    - *Original look* (Tripo from the 2D drawing, ~$0.30 a piece, shapes inferred).
    - Without CAD, only *Original look*.
  - **Export** — print files (STL, mm, per section, when the reference publishes them), the whole model (GLB for Blender / Fusion).
- The 3D view of a teardown shows only what the user built.

## 5. The main tutor's Build
- Keeps its three routes (try the idea · small version · the real thing).
- "The real thing" opens the main component's Look inside → Build; the detailed parts, printing, 3D and exports live only there.

## 6. Reference arms with CAD
Saved in `public/models/arm-cad/`, loaded when the server starts and found by the arm library id named in a teardown's `build.basedOn`. Nothing is regenerated for existing works; a teardown only picks one up when its build is based on it.

| Design (id) | 3D model | Print files | Licence |
|---|---|---|---|
| PAROL6 (`parol6`) | Source Robotics URDF; 10 pieces with separate drives, plus belts, pulleys, bearings and J4–J6 motors (`parol6-mechanics.glb`) | 6 sections, makers' STLs | Model CC BY 4.0; print files CERN-OHL-S-2.0 |
| Thor (`thor`) | 7 pieces: base, Art 1–6; 0.617 m; assembled from b-adkins/thor_arm_description (GPL-3.0) | 8 sections, 49 STLs from AngelLM/Thor `stl/` | CC BY-SA 4.0 |
| BCN3D Moveo (`bcn3d-moveo`) | 7 pieces: base with electronics box, shoulder, upper arm, forearm, wrist, gripper body, gripper fingers; 0.613 m; assembled from jesseweisberg/moveo_ros (MIT) | 6 sections, 32 STLs from BCN3D-Moveo `STL files/` | MIT |

- Thor and Moveo are one mesh per articulation: their motors, gears and belts are inside it, not separate pieces.
- Each print zip has a millimetre size table and Blender / Fusion / slicer import steps.
- Add another arm: `scripts/arm-cad/designs/<id>.mjs`, then `build-arm-cad.mjs <id> <urdf>` and `pack-arm-print.mjs <id> <STL folder>`.
