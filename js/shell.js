import * as THREE from 'three';
import { GeoBuilder } from './geo.js';

// The passenger compartment as a closed shell, in the car's body frame (+x = left, +y up, +z forward).
// Everything here is one connected structure: floor and sills, four doors with their window frames and glass, the
// bulkhead / dash on the front, the rear parcel shelf and rear wall with the back window, three pillars per side that
// run from the sill all the way up into the roof, a roof panel and a headliner under it.
//
// Dimensions (metres), roughly a VAZ-2106 cabin:
//   half width 0.88 at the sills, cabin from z = -1.62 (rear wall) to z = 0.86 (dash top), floor y = -0.26, roof y = 1.0.
export const SH = {
  floorY: -0.26, sillY: 0.2, beltY: 0.52, roofY: 1.0, roofT: 0.045,
  halfW: 0.9, zRear: -1.62, zDash: 0.86, zWsTop: 0.38, wsTopY: 0.97,
};

const SPLIT = [
  // door boundaries along z (front door, rear door); posts sit between them
  { z0: -0.08, z1: 0.62, name: 'front' },
  { z0: -1.0, z1: -0.14, name: 'rear' },
];

export function buildShell(col) {
  // col: palette
  const { paint, paintDark, trim, rubber, chrome, glassTint, cloth, headliner, floor } = col;
  const body = new GeoBuilder();     // opaque, shaded by vertex colours
  const glass = new GeoBuilder();    // translucent glass (drawn in its own mesh)

  const hw = SH.halfW, fl = SH.floorY, rf = SH.roofY, T = SH.roofT;

  // ---- floor, rocker panels (sills) ----
  body.box(0, fl, -0.4, hw * 2, 0.05, 2.5, floor);
  for (const sx of [-1, 1]) {
    body.box(sx * (hw - 0.02), (fl + SH.sillY) / 2, -0.38, 0.1, SH.sillY - fl, 2.46, paintDark);   // inner sill block
    body.box(sx * (hw + 0.01), SH.sillY - 0.02, -0.38, 0.06, 0.06, 2.46, chrome);                    // sill trim
  }

  // ---- roof: a real slab (outer skin + thickness + headliner), overhanging nothing, sitting ON the pillars ----
  const roofZ0 = SH.zRear - 0.02, roofZ1 = SH.zWsTop + 0.12;
  body.box(0, rf + T / 2, (roofZ0 + roofZ1) / 2, hw * 2 - 0.02, T, roofZ1 - roofZ0, paint);              // outer skin
  body.box(0, rf - 0.02, (roofZ0 + roofZ1) / 2, hw * 2 - 0.1, 0.03, roofZ1 - roofZ0 - 0.04, headliner);   // headliner under it
  // gutters / drip rails along the roof edge, front header
  for (const sx of [-1, 1]) body.box(sx * (hw - 0.02), rf - 0.015, (roofZ0 + roofZ1) / 2, 0.05, 0.06, roofZ1 - roofZ0, paintDark);
  body.box(0, rf - 0.015, roofZ1 - 0.02, hw * 2 - 0.02, 0.07, 0.06, paintDark);                           // windshield header
  body.box(0, rf - 0.015, roofZ0 + 0.02, hw * 2 - 0.02, 0.07, 0.06, paintDark);                            // rear header

  // ---- pillars: lean back like real ones, and the top ends are buried in the roof so nothing floats ----
  const pillar = (x, y0, z0, y1, z1, w, d, c) => body.beam(x, y0, z0, x, y1, z1, w, c, d);
  for (const sx of [-1, 1]) {
    const x = sx * (hw - 0.03);
    // A: from the cowl up and back to the roof corner (this one used to stop short of the roof)
    pillar(x, SH.beltY - 0.02, SH.zDash - 0.02, rf + 0.01, SH.zWsTop + 0.05, 0.075, 0.055, paint);
    // B: between the doors
    pillar(x, SH.sillY, -0.11, rf + 0.01, -0.11, 0.08, 0.1, paint);
    // C: behind the rear window, leans forward at the top into the roof
    pillar(x, SH.sillY, SH.zRear + 0.02, rf + 0.01, SH.zRear + 0.16, 0.1, 0.12, paint);
    // inner trim covers on A and B so they read as covered pillars from inside
    pillar(x - sx * 0.03, SH.beltY, SH.zDash - 0.04, rf - 0.02, SH.zWsTop + 0.04, 0.03, 0.04, trim);
  }

  // ---- doors: panel below the belt line, window frame above it, glass, handle, mirror, quarter-light ----
  for (const sx of [-1, 1]) {
    const x = sx * hw;
    for (const d of SPLIT) {
      const zc = (d.z0 + d.z1) / 2, L = d.z1 - d.z0;
      // lower door skin (outer), the inner door card, and the thin edge that closes the door's thickness
      body.box(x + sx * 0.03, (SH.sillY + SH.beltY) / 2, zc, 0.05, SH.beltY - SH.sillY, L, paint);
      body.box(x - sx * 0.04, (SH.sillY + SH.beltY) / 2, zc, 0.04, SH.beltY - SH.sillY, L - 0.04, cloth);
      body.box(x, SH.beltY + 0.015, zc, 0.09, 0.04, L, paintDark);                                        // belt moulding
      // window frame: top rail + the door-edge uprights; the posts are the pillars above
      body.box(x, rf - 0.06, zc, 0.07, 0.05, L, paint);
      body.box(x - sx * 0.01, (SH.beltY + rf) / 2, d.z0, 0.06, rf - SH.beltY - 0.04, 0.035, rubber);
      body.box(x - sx * 0.01, (SH.beltY + rf) / 2, d.z1, 0.06, rf - SH.beltY - 0.04, 0.035, rubber);
      // glass (slightly inset)
      glass.box(x - sx * 0.005, (SH.beltY + rf) / 2 - 0.02, zc, 0.012, rf - SH.beltY - 0.1, L - 0.06, glassTint);
      // handle (outside) and a door pull (inside)
      body.box(x + sx * 0.06, SH.beltY - 0.07, d.z0 + (sx > 0 ? 0.1 : 0.1), 0.03, 0.03, 0.14, chrome);
      body.box(x - sx * 0.07, SH.beltY - 0.08, zc, 0.04, 0.035, 0.22, trim);
      // lock pin
      body.box(x - sx * 0.05, SH.beltY + 0.045, d.z0 + 0.1, 0.012, 0.045, 0.012, chrome);
    }
    // door shut lines (dark gaps) between door, B pillar and the fenders
    body.box(x + sx * 0.056, (SH.sillY + SH.beltY) / 2, -0.11, 0.004, SH.beltY - SH.sillY, 0.01, rubber);
    // wing mirror, on the front door's top corner
    body.box(x + sx * 0.12, SH.beltY + 0.07, 0.54, 0.018, 0.02, 0.12, trim);                              // arm
    body.box(x + sx * 0.2, SH.beltY + 0.11, 0.52, 0.13, 0.085, 0.02, rubber);                             // housing
    glass.box(x + sx * 0.2, SH.beltY + 0.11, 0.508, 0.115, 0.07, 0.006, [0.62, 0.68, 0.7]);              // mirror glass
  }

  // ---- front: scuttle, windscreen, wipers (from outside, for completeness the glass is a proper pane) ----
  body.box(0, SH.beltY - 0.04, SH.zDash + 0.06, hw * 2, 0.08, 0.2, paint);                                // cowl top
  const wsTop = SH.wsTopY, wsBot = SH.beltY - 0.02, zTop = SH.zWsTop + 0.05, zBot = SH.zDash;
  glass.box(0, (wsTop + wsBot) / 2, (zTop + zBot) / 2, hw * 2 - 0.18, 0.012, 0.01, glassTint);
  // windscreen as an oblique pane: build it from a beam so it follows the A pillars' rake
  glass.beam(0, wsBot, zBot - 0.01, 0, wsTop, zTop, hw * 2 - 0.17, glassTint, 0.01);
  body.beam(0, wsBot + 0.01, zBot, 0, wsBot + 0.01, zBot, hw * 2 - 0.2, rubber, 0.04);                    // base seal

  // ---- rear: parcel shelf, rear window, boot lid line, quarter panels, seats ----
  body.box(0, SH.beltY - 0.05, SH.zRear + 0.26, hw * 2 - 0.1, 0.05, 0.5, cloth);                         // parcel shelf
  body.box(0, (fl + SH.beltY) / 2 - 0.02, SH.zRear + 0.02, hw * 2 - 0.04, SH.beltY - fl, 0.06, paint);    // rear wall / bulkhead panel
  glass.beam(0, SH.beltY + 0.0, SH.zRear + 0.2, 0, rf - 0.06, SH.zRear + 0.06, hw * 2 - 0.46, glassTint, 0.01);  // rear window
  body.beam(0, SH.beltY, SH.zRear + 0.2, 0, SH.beltY, SH.zRear + 0.2, hw * 2 - 0.4, rubber, 0.03);       // seal
  // trunk: the car body continues behind the cabin up to z = -2.35 (visible from the back and in the mirrors)
  body.box(0, (fl + SH.beltY) / 2, -2.0, hw * 2 - 0.06, SH.beltY - fl, 0.76, paint);                       // boot box
  body.box(0, SH.beltY + 0.01, -1.98, hw * 2 - 0.1, 0.04, 0.7, paintDark);                                // boot lid
  body.box(0, fl + 0.05, -2.38, hw * 2 - 0.1, 0.09, 0.08, chrome);                                        // rear bumper
  body.box(0, SH.beltY - 0.24, -2.37, 0.5, 0.08, 0.025, [0.9, 0.9, 0.85]);                                // number plate
  for (const sx of [-1, 1]) body.box(sx * 0.62, SH.beltY - 0.13, -2.375, 0.26, 0.1, 0.03, [0.72, 0.08, 0.06]);   // tail lights
  // rear seat
  body.box(0, 0.0, -0.78, 1.36, 0.14, 0.52, cloth);                                                        // cushion
  body.box(0, 0.26, -1.06, 1.36, 0.5, 0.14, cloth);                                                        // back rest

  // ---- engine bay: wings, hood, grille, bumper and headlights, so the nose exists when you turn around or see it in glass ----
  const nose = SH.zDash + 0.16, noseEnd = SH.zDash + 1.38;
  body.box(0, (fl + SH.beltY) / 2 - 0.02, (nose + noseEnd) / 2, hw * 2 - 0.04, SH.beltY - fl, noseEnd - nose, paint);   // front box (wings + bay)
  body.beam(0, SH.beltY + 0.02, (nose + noseEnd) / 2, 0, SH.beltY + 0.02, (nose + noseEnd) / 2, hw * 2 - 0.12, paintDark, noseEnd - nose - 0.06);   // hood
  body.box(0, SH.beltY - 0.12, noseEnd + 0.01, 0.9, 0.2, 0.04, rubber);                                                 // grille
  body.box(0, fl + 0.06, noseEnd + 0.02, hw * 2 - 0.06, 0.1, 0.08, chrome);                                              // front bumper
  for (const sx of [-1, 1]) body.box(sx * 0.62, SH.beltY - 0.1, noseEnd + 0.015, 0.22, 0.14, 0.03, [0.95, 0.9, 0.7]);     // headlights
  // ---- front of the cabin: bulkhead / dash base (the dash itself is in cabin.js) ----
  body.box(0, (fl + SH.beltY) / 2 - 0.02, SH.zDash + 0.02, hw * 2 - 0.04, SH.beltY - fl, 0.06, paintDark);

  return { body, glass };
}
