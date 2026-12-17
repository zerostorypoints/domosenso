// Original vector artwork. All coordinates are local to a centred stage.
export const scenes = ["rockets", "sweets", "rainbow", "strength"];
const icons = [
  "M7 12Q11 2 22 2Q22 13 12 17ZM9 8Q4 7 2 12H7M16 15Q17 20 12 22V17M7 16Q3 16 2 22Q8 21 8 17M17.7 8.3a2 2 0 1 1-4 0a2 2 0 1 1 4 0",
  "M12 21S2 15 2 8a5.3 5.3 0 0 1 10-2 5.3 5.3 0 0 1 10 2c0 7-10 13-10 13z",
  "M10 3l2.5 7L20 13l-7.5 2.5L10 22l-2.5-6.5L1 13l6.5-3zM19 1v6M16 4h6",
  "M2 10v4m3-7v10m3-12v14m0-7h8m0-7v14m3-12v10m3-7v4",
];
export function badge(scene) {
  const index = scenes.indexOf(scene);
  const path = icons[index] ?? "M12 2L15 9L22 12L15 15L12 22L9 15L2 12L9 9Z";
  const node = document.createElement("span");
  node.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    path +
    '"/></svg>';
  return node.firstElementChild;
}

// The containing stage supplies the text. The drawing never writes to HA.
export function artwork(canvas, scene) {
  // A single scene is the unload receipt. A list is one shared sky for the podium.
  const podium = Array.isArray(scene);
  const compact = podium && scene.length > 2;
  const n = scene === "plates" ? -1 : scenes.includes(scene) ? scenes.indexOf(scene) : 4;
  const pi = Math.PI,
    sin = Math.sin,
    cos = Math.cos;
  let W,
    H,
    g,
    time = 1;
  function at(x, y, s, r, draw) {
    g.save();
    g.translate(x, y);
    g.rotate(r);
    g.scale(s, s);
    draw();
    g.restore();
  }
  function oval(x, y, a, b, c, r = 0) {
    g.beginPath();
    g.ellipse(x, y, a, b, r, 0, pi * 2);
    g.fillStyle = c;
    g.fill();
  }
  function path(d, c, l = 0) {
    const p = new Path2D(d);
    if (l) {
      g.strokeStyle = c;
      g.lineWidth = l;
      g.stroke(p);
    } else {
      g.fillStyle = c;
      g.fill(p);
    }
  }
  function line(x, y, u, v, c, l) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(u, v);
    g.lineWidth = l;
    g.strokeStyle = c;
    g.stroke();
  }
  function glow(x, y, r, c) {
    let f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, c);
    f.addColorStop(1, "transparent");
    g.fillStyle = f;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  function star(x, y, s, c) {
    at(x, y, s, 0, () => path("M0-9 Q1-1 7 0 Q1 1 0 9 Q-1 1-7 0 Q-1-1 0-9", c));
  }
  function ship(enemy, bank) {
    if (enemy) {
      line(-19, 0, 19, 0, "#a7b0cd", 7);
      for (const k of [-1, 1])
        at(18 * k, 0, 1, 0, () => {
          g.scale(k, 1);
          const d = "M-4-18L3-24L11-13V13L3 24L-4 18Z";
          path(d, "#111727");
          path(d, "#98acca", 1.8);
          for (let y of [-19, 0, 19]) line(2, 0, y === 0 ? 11 : 3, y, "#677693", 1.2);
        });
      oval(0, 0, 11, 11, "#8b9cbd");
      oval(0, 1, 8, 8, "#121f36");
      oval(0, 2, 4, 5, "#f44e62");
      oval(-2, -1, 2, 2, "#ffcb9d");
    } else {
      at(-21, 0, 1, 0, () => {
        g.scale(0.91 + 0.12 * sin(time * 84 + bank * 4), 1);
        glow(-10, 0, 19, "#ff752cd9");
        path("M0-6Q-11-10-27 0Q-11 10 0 6Z", "#ff7639");
        path("M0-4Q-8-5-19 0Q-8 5 0 4Z", "#fff590");
      });
      for (const k of [-1, 1])
        at(0, 0, 1, 0, () => {
          g.scale(1, k);
          path("M-19 6Q-27 14-26 23Q-17 16-1 13L-7 6Z", k < 0 ? "#ff6e54" : "#e44438");
        });
      path("M-24-8H-14V8H-24Z", "#73859f");
      path("M-19-10Q9-23 35 0Q9 23-19 10Z", "#fff8eb");
      path("M-19 5Q9 13 35 0Q9 23-19 10Z", "#b2cce6");
      path("M16-11Q26-8 35 0Q26 8 16 11Q21 0 16-11", "#ff503d");
      oval(4, 0, 9, 9, "#375475");
      oval(4, 0, 6.7, 6.7, "#40c9f8");
      oval(3, -2, 3.8, 1.9, "#d6fbff", -0.55);
      path("M-26 0Q-17-5-7 0Q-17 5-26 0", "#ff593f");
    }
  }
  function flight(t) {
    const x = 2 * t * pi;
    at(225, 10, 1, 0, () => {
      oval(0, 0, 48, 48, "#4961ac");
      oval(6, 5, 45, 46, "#24396c");
      oval(0, 0, 77, 6, "#9fbeff66", -0.29);
      oval(6, 10, 40, 36, "#24396c");
    });
    for (let i = 0; i < 12; i++) {
      let a = x * (i % 2 ? 1 : -1) + i * 2.4,
        k = i % 2 === 0,
        X = sin(a) * 235,
        Y = cos(a * 2 + i) * 32 - 16;
      at(X, Y, 0.29 + 0.055 * (i % 4), k ? sin(a) * 0.6 : (cos(a) < 0 ? pi : 0) + 0.26 * sin(a * 2), () =>
        ship(k, cos(a)),
      );
    }
    for (let i = 0; i < 6; i++) {
      let f = (t * 4 + i * 0.1667) % 1,
        X = -85 + 175 * f,
        Y = 14 - 28 * f + i * 2;
      line(X, Y, X + 15, Y - 3, i % 2 ? "#ff8370" : "#78fdb6", 1.8);
    }
    for (let i of [-1, 1]) {
      const a = x + i * 0.6,
        X = i * (78 + cos(a) * 24),
        Y = 6 + sin(a) * 22;
      at(X, Y, 1.09 + 0.18 * cos(a), i < 0 ? -0.25 + 0.18 * sin(a) : 0.23 * cos(a), () =>
        ship(i === 1, sin(a + 0.9)),
      );
    }
    at(-5 + 24 * sin(x), 17, 1.15, 0, () => {
      glow(0, 0, 23, "#ff8d44");
      star(0, 0, 1.1, "#fff2b1");
    });
  }
  function heart(c) {
    const d = "M0 20C-8 13-28 2-21-12Q-13-26 0-13Q14-26 21-12C28 1 9 14 0 20";
    path(d, c);
    path("M-16-7Q-13-15-7-12", "#ffffff99", 3);
  }
  function cookie() {
    oval(0, 3, 24, 24, "#a44d28");
    oval(0, 0, 24, 24, "#efa54c");
    oval(-1, -2, 22, 21, "#ffc475");
    for (let j = 0; j < 9; j++) {
      let x = sin(9 * j) * Math.sqrt(j) * 6,
        y = cos(9 * j) * Math.sqrt(j) * 6;
      oval(x, y, 3 + (j % 2), 3.5, "#683324", j);
      oval(x - 1, y - 1, 1.4, 1, "#a75a35");
    }
  }
  function sweets(t) {
    for (let j = 0; j < (podium && scene.length > 1 ? 0 : 13); j++) {
      let f = (t + j * 0.618) % 1,
        x = (j % 2 ? 1 : -1) * (65 + j * 14) + sin(f * 9) * 14,
        y = 60 - 118 * f;
      at(x, y, (0.5 + 0.18 * cos(j)) * sin(f * pi), f * 4 + j, () =>
        j % 3 ? heart(j % 2 ? "#ff96a7" : "#ff466d") : cookie(),
      );
    }
    for (let k of [-1, 1])
      at(k * ((compact ? 44 : 72) + (compact ? 6 : 10) * cos(t * 2 * pi)),
        (compact ? k * 28 : 11) - (compact ? 14 : 28) * Math.abs(sin(t * pi * 3)),
        compact ? .73 : 1.12, k * (t * 3 - 0.6), cookie);
    at(0, 2 + 4 * sin(t * 4 * pi), 1.55 + 0.18 * sin(t * 6 * pi), sin(t * 2 * pi) * 0.15, () => {
      glow(0, 0, 63, "#fa457666");
      heart("#fa4267");
    });
  }
  function springPet(t, k) {
    const cat = k > 0;
    const a = pi * 4 * t + k,
      dx = 19 + 9 * cos(a),
      bounce = 8 * Math.abs(sin(a));
    at(-dx, -bounce, 1, 0, () => {
      if (cat) {
        at(-7, 1, 1, 0.25 * sin(a), () => {
          path("M0 0C-26 0-21-38-9-31Q-4-28-12-24", "#c2b4ff", 6);
          line(-16,-14,-21,-13,"#716aae",3);
          line(-15,-22,-20,-24,"#716aae",3);
        });
      } else path("M-7-1Q-31-12-20-25", "#fdc880", 5);
      oval(0, 0, 13, 14, cat ? "#9289df" : "#c97337");
      line(-4, 7, -8 + 5 * cos(a), 19, cat ? "#e7dfff" : "#fac07a", 7);
    });
    for (let j = 0; j < 7; j++) {
      let x = -dx + 7 + (j * (2 * dx - 14)) / 6;
      g.beginPath();
      g.ellipse(x, -bounce - 4 * sin(j * 0.49), 5, 10, 0.18, 0, pi * 2);
      g.strokeStyle = j % 2 ? "#b0d8ff" : "#edeaff";
      g.lineWidth = 2.6;
      g.stroke();
    }
    at(dx, -bounce, 1, 0, () => {
      line(0, 6, 5 - 6 * cos(a), 19, cat ? "#e7dfff" : "#fac07a", 7);
      if (cat) {
        oval(0, 0, 13, 15, "#a59cf0");
        oval(2, 2, 8, 9, "#fff1e4");
        at(4, -22, 1, .10 * sin(a), () => {
          path("M-16-4L-16-21L-3-11H4L16-21L16-3Z", "#c2b4ff");
          path("M-13-6L-14-16L-6-10M12-6L14-16L6-10", "#fe9dbc");
          oval(0, 0, 17, 14, "#c2b4ff");
          for (const side of [-1, 1]) {
            oval(side*7, -2, 2.8, 3.6, "#261c42");
            oval(side*7+1, -3, .9, 1, "#fff");
            oval(side*3, 5, 5, 4, "#fff1e4");
            line(side*10, 4, side*22, 2, "#fff1e4", 1.4);
            line(side*10, 6, side*21, 9, "#fff1e4", 1.4);
          }
          path("M-3 2L3 2L0 5Z", "#bc4871");
          path("M-3-13L0-7L3-13Z", "#716aae");
        });
        return;
      }
      oval(0, 0, 13, 15, "#de8848");
      oval(4, -11, 13, 4, "#51cfb7");
      oval(5, -23, 16, 15, "#ec9e50");
      oval(15, -17, 12, 8, "#ffdb9d");
      oval(24, -20, 5, 4, "#271d37");
      oval(10, -25, 2.4, 3, "#271d37");
      oval(-8, -21, 7, 14, "#8e452b", 0.35 + 0.45 * sin(a));
    });
  }
  function magic(t) {
    let a = t * 4 * pi;
    if (!podium) for (let j = 0; j < 4; j++) {
      g.beginPath();
      g.arc(0, 110, 137 + j * 6, pi * 1.14, pi * 1.86);
      g.strokeStyle = ["#86ffe3", "#ffdc84", "#ff83ac", "#bab3ff"][j] + "77";
      g.lineWidth = 5;
      g.stroke();
    }
    for (let k of [-1, 1])
      at((compact ? 90 : 110) * k, 20, compact ? .54 : 0.85, 0, () => {
        g.scale(-k, 1);
        springPet(t, k);
      });
    at(0, 2 - 8 * Math.abs(sin(a)), 1.04, 0.055 * sin(a), () => {
      for (let j = 0; j < 3; j++)
        at(-18, j * 4, 1, 0.2 * sin(a + j), () =>
          path("M0 0Q-24-24-38 11Q-22 1-13 9Z", ["#d287f2", "#ff95ba", "#85edda"][j]),
        );
      for (let k of [-1, 1])
        for (let j of [-1, 1]) {
          let X = k * 14 + j * 4,
            Y = 29 - 6 * j * sin(a),
            u = X + sin(a) * j * 9;
          line(X, 9, u, Y, j === 1 ? "#fff4fc" : "#c7bceb", 7);
          line(u, Y, u, Y + 2, "#f4a3c4", 7);
        }
      oval(0, 4, 26, 16, "#fff5ff");
      line(14, 3, 23, -21, "#fff5ff", 19);
      path("M22-35Q-7-41 1-11L-5-3Q11-3 15-15L27-26Z", "#b181f6");
      path("M21-26L13-43Q26-41 28-27", "#fff5ff");
      path("M28-31L41-53L37-28", "#ffd269");
      oval(28, -23, 17, 15, "#fff7ff");
      oval(39, -15, 12, 9, "#ffc3e1");
      oval(32, -25, 2.4, 3.5, "#432846");
      oval(44, -16, 1.3, 1.7, "#ae689f");
      oval(24, -19, 4, 2, "#ffafc9");
      path("M32-34Q19-45 11-26Q24-26 32-34", "#f68dbc");
      star(39, -51, 0.6, "#fff8c4");
    });
  }
  function lift(t) {
    for (let k of (podium && scene.length > 1 ? [0] : [-1, 1, 0]))
      at(k * 120, k ? 15 : 8, k ? 0.74 : 1, 0, () => {
        const p = 0.5 - 0.5 * cos(3 * pi * Math.min(1, t * (1.22 + k * 0.08))),
          raise = Math.min(1, p * 1.14 + t * 0.13),
          bend = 9 * (1 - raise),
          bar = -10 - 42 * raise,
          skin = k < 0 ? "#b96c44" : k > 0 ? "#da915d" : "#f0ad72",
          shirt = k < 0 ? "#ff9c59" : k > 0 ? "#77cbb5" : "#f35447";
        oval(0, 39, 38, 4, "#0e1226");
        for (let s of [-1, 1]) {
          line(s * 8, 10 + bend, s * (17 + bend), 24, skin, 14);
          line(s * (17 + bend), 24, s * 18, 36, skin, 10);
          line(s * 15, 37, s * 26, 37, "#d4e1fa", 7);
          line(s * 15, -9 + bend, s * (32 + 6 * (1 - raise)), -1 - 25 * raise, skin, 15);
          line(s * (32 + 6 * (1 - raise)), -1 - 25 * raise, s * 30, bar, skin, 11);
        }
        at(0, bend, 1, 0, () => {
          path("M-19-14Q0-24 19-14L12 9L18 18H-18L-12 9Z", shirt);
          line(-12, 6, 12, 6, "#202638", 7);
          line(-3, 6, 3, 6, "#ffd661", 5);
          oval(0, -23, 13, 14, skin);
          oval(0, -32, 13, 6, "#3a2627");
          for (let s of [-1, 1]) {
            oval(s * 5, -24, 1.5, 2, "#2c1e25");
            oval(s * 5, -17, 7, 3.5, "#3a2627", s * 0.23);
          }
        });
        line(-63, bar, 63, bar, "#d4e6ff", 4);
        for (let s of [-1, 1]) {
          line(s * 48, bar - 14, s * 48, bar + 14, "#56617d", 10);
          line(s * 57, bar - 10, s * 57, bar + 10, "#92a4bf", 6);
          line(s * 48, bar - 13, s * 48, bar - 6, "#9badc8", 5);
          oval(s * 30, bar, 6, 5, skin);
        }
      });
  }
  function paint(t) {
    time = t;
    const tone = n === -1 ? "#175d68" : ["#254d91", "#853458", "#563990", "#87512d", "#295764"][n];
    g.fillStyle = artBackground;
    g.fillRect(0, 0, W, H);
    glow(W * 0.5, H * 0.86, W * 0.7, tone);
    g.lineCap = "round";
    g.lineJoin = "round";

    const scale = Math.min(W / 348, H / 138, 1.54);
    at(W / 2, H * 0.52, scale, 0, () => {
      for (let j = 1; j < 83; j++) {
        let x = ((j * j * 17.391) % 620) - 310,
          y = ((j * 71.67) % 115) - 56;
        g.globalAlpha = 0.48 + 0.39 * cos(j * 7 + pi * 2 * t);
        if (j % 5 === 0) star(x, y, 0.4 + (j % 4) / 9, "#ffe8c6");
        else oval(x, y, 0.6 + (j % 3) * 0.39, 0.9, "#fffaff");
      }
      g.globalAlpha = 1;
      if (n === -1) plates();
      else if (n < 4) [flight, sweets, magic, lift][n](t);
      else
        for (let j = 0; j < 12; j++) {
          const angle = (j * pi) / 6 + t;
          const radius = 25 + 28 * t;
          star(cos(angle) * radius, sin(angle) * radius, 0.75, "#ffdf94");
        }
    });
  }
  function plates() {
    for (let i = 0; i < 5; i++) {
      const x = i * 33 - 66;
      oval(x, 0, 32, 39, "#a4e2e5", 0.28);
      oval(x - 4, -2, 31, 38, "#e5ffff", 0.28);
      oval(x - 6, -2, 23, 29, "#98d8e2", 0.28);
      oval(x - 4, -1, 22, 28, "#d0f3f5", 0.28);
    }
    for (let j = -3; j <= 3; j++) line(j * 35, 34, j * 35 - 10, 9, "#64adaf", 5);
    line(-116, 34, 116, 34, "#81d5c8", 6);
    for (let k of [-1, 1]) {
      star(k * 130, -22, 1.1, "#f8e1a3");
      star(k * 110, -38, 0.53, "#fff");
    }
  }

  function squadron(t) {
    for (const k of [-1, 1]) at(-44, 32 * k, .46, -.27, () => ship(false, k));
    const drift = sin(t * 2 * pi);
    at(12 + drift * 9, -5, 1.65, -.33 + .08 * drift, () => ship(false, 0));
  }

  function sky(t, y, height) {
    time = t;
    g.fillStyle = "#0b1126";
    g.fillRect(0, 0, W, H);
    g.lineCap = g.lineJoin = "round";
    if (!scene.length) {
      glow(W / 2, y, W * .64, "#277984");
      at(W / 2, y, Math.min(height / 122, W / 310), 0, plates);
      return;
    }
    const colors = { rockets: "#438fff", sweets: "#ff548e", rainbow: "#be7aff", strength: "#ffa64b", stars: "#85ded2" };
    const slot = (W < 600 ? .96 : .90) * W * (scene.length === 2 && W >= 600 ? .84 : 1) / scene.length;
    const centre = i => W / 2 + (i - (scene.length - 1) / 2) * slot;
    scene.forEach((id, i) => glow(centre(i), y + height * .45, Math.max(height * 1.3, slot), colors[id] + "a0"));
    for (let j = 1; j <= 110; j++) {
      const x = (j * .61803399 % 1) * W, h = (j * j * .14731 % 1) * H;
      if (h < y - height * .42 && Math.abs(x - W / 2) < W * .36) continue;
      g.globalAlpha = .5 + .33 * cos(j + t * 4 * pi);
      if (j % 7 === 0) star(x, h, .34 + j % 3 * .18, "#fff1b9");
      else oval(x, h, .95, .95, "#e3f0ff");
    }
    g.globalAlpha = 1;
    const ribbon = scene.includes("rainbow") ? ["#ff99bb", "#ffd789", "#81e3d4", "#83bcff", "#c998ff"] :
      Array.from(new Set(scene.map(id => colors[id])));
    ribbon.forEach((color, j) => {
      const mid = y + height * (.2 + j * .023);
      g.beginPath();
      g.moveTo(0, mid);
      g.bezierCurveTo(W * .30, mid - height * .82, W * .67, mid + height * .46, W, mid - height * .4);
      g.strokeStyle = color + "70";
      g.lineWidth = height * .018;
      g.stroke();
    });
    if (scene.includes("rockets") && !compact) {
      at(W * .91, y - height * .21, Math.min(.85, W / 860), -.35, () => {
        oval(0, 0, 31, 31, "#899bff");
        oval(4, 4, 28, 28, "#3c4e9a");
        oval(0, 0, 49, 4, "#c8d3ffc0");
      });
    }
    const actors = { rockets: squadron, sweets, rainbow: magic, strength: lift,
      stars: () => star(0, 0, 4 + .5 * sin(t * pi * 4), "#ffdf94") };
    const widths = { rockets: 165, sweets: compact ? 155 : 226, rainbow: compact ? 248 : 310,
      strength: scene.length === 1 ? 360 : 150, stars: 95 };
    scene.forEach((id, i) => {
      const scale = Math.min(slot * .96 / widths[id], height / (id === "rockets" ? 158 : 190));
      at(centre(i), y + height * .024 * sin(t * 2 * pi + i), scale, 0, () => actors[id](t));
    });
  }

  return (t, centre, heightAvailable) => {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    if (!W || !H) return;
    g ??= canvas.getContext("2d");
    if (!g) return;
    const d = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(W * d),
      height = Math.round(H * d);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    g.setTransform(d, 0, 0, d, 0, 0);
    if (podium) sky(t, centre, heightAvailable);
    else paint(t);
  };
}

export const artBackground = "#101426";
export function accent(scene) {
  const color = ["#5095ee", "#f25b97", "#bc77f5", "#e79434"][scenes.indexOf(scene)];
  return color ? "color-mix(in srgb, " + color + " 76%, var(--text))" : "var(--s1)";
}
