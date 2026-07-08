const VERTEX_SHADER = `
  attribute vec3 aPosition;
  varying vec3 vPosition;
  uniform mat4 uProjection;
  uniform mat4 uView;

  void main() {
    vPosition = aPosition;
    gl_Position = uProjection * uView * vec4(aPosition, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  varying vec3 vPosition;
  uniform sampler2D uTexture;
  uniform bool uHasTexture;

  const float PI = 3.141592653589793;

  void main() {
    if (!uHasTexture) {
      float band = 0.5 + 0.5 * sin(atan(vPosition.z, vPosition.x) * 10.0);
      vec3 base = mix(vec3(0.055, 0.06, 0.07), vec3(0.12, 0.14, 0.16), band);
      gl_FragColor = vec4(base, 1.0);
      return;
    }

    vec3 dir = normalize(vPosition);
    float lon = atan(dir.z, dir.x);
    float lat = asin(clamp(dir.y, -1.0, 1.0));
    vec2 uv = vec2(0.5 - lon / (2.0 * PI), 0.5 + lat / PI);
    gl_FragColor = texture2D(uTexture, uv);
  }
`;

const state = {
  linked: true,
  fov: 70,
  activeViewer: null,
};

class PanoramaViewer {
  constructor(options) {
    this.canvas = options.canvas;
    this.pane = options.pane;
    this.status = options.status;
    this.name = options.name;
    this.yaw = 0;
    this.pitch = 0;
    this.texture = null;
    this.hasTexture = false;
    this.isDragging = false;
    this.lastPointer = { x: 0, y: 0 };

    this.gl = this.canvas.getContext("webgl", { antialias: true });
    if (!this.gl) {
      this.status.textContent = "浏览器不支持 WebGL";
      return;
    }

    this.initProgram();
    this.initGeometry();
    this.bindPointerEvents();
    this.resize();
    this.render();
  }

  initProgram() {
    const gl = this.gl;
    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || "WebGL program link failed");
    }

    this.program = program;
    this.locations = {
      position: gl.getAttribLocation(program, "aPosition"),
      projection: gl.getUniformLocation(program, "uProjection"),
      view: gl.getUniformLocation(program, "uView"),
      texture: gl.getUniformLocation(program, "uTexture"),
      hasTexture: gl.getUniformLocation(program, "uHasTexture"),
    };
  }

  initGeometry() {
    const gl = this.gl;
    const { vertices, indices } = createSphere(80, 40);
    this.indexCount = indices.length;

    this.vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);

    this.indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    gl.disable(gl.DEPTH_TEST);
  }

  bindPointerEvents() {
    this.canvas.addEventListener("pointerdown", (event) => {
      this.isDragging = true;
      state.activeViewer = this;
      this.lastPointer = { x: event.clientX, y: event.clientY };
      this.canvas.setPointerCapture(event.pointerId);
    });

    this.canvas.addEventListener("pointermove", (event) => {
      if (!this.isDragging) return;
      const dx = event.clientX - this.lastPointer.x;
      const dy = event.clientY - this.lastPointer.y;
      this.lastPointer = { x: event.clientX, y: event.clientY };
      this.setView(this.yaw - dx * 0.005, this.pitch + dy * 0.005, true);
    });

    this.canvas.addEventListener("pointerup", (event) => {
      this.isDragging = false;
      this.canvas.releasePointerCapture(event.pointerId);
    });

    this.canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const nextFov = clamp(state.fov + Math.sign(event.deltaY) * 4, 35, 95);
        setFov(nextFov);
      },
      { passive: false },
    );
  }

  setView(yaw, pitch, sourceUserInput = false) {
    this.yaw = yaw;
    this.pitch = clamp(pitch, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
    this.render();

    if (state.linked && sourceUserInput) {
      viewers.forEach((viewer) => {
        if (viewer !== this) viewer.setView(this.yaw, this.pitch);
      });
    }
  }

  async loadFile(file) {
    if (!file) return;
    const image = await loadImage(URL.createObjectURL(file));
    this.setTexture(image);
    this.hasTexture = true;
    this.name.textContent = file.name;
    this.status.textContent = file.name;
    this.pane.classList.add("has-image");
    this.render();
  }

  setTexture(image) {
    const gl = this.gl;
    if (this.texture) gl.deleteTexture(this.texture);

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  }

  resize() {
    if (!this.gl) return;
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayWidth = Math.floor(width * dpr);
    const displayHeight = Math.floor(height * dpr);

    if (this.canvas.width !== displayWidth || this.canvas.height !== displayHeight) {
      this.canvas.width = displayWidth;
      this.canvas.height = displayHeight;
    }

    this.gl.viewport(0, 0, displayWidth, displayHeight);
    this.render();
  }

  render() {
    const gl = this.gl;
    if (!gl) return;

    gl.clearColor(0.035, 0.038, 0.043, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const projection = perspective((state.fov * Math.PI) / 180, aspect, 0.1, 100);
    const view = viewMatrix(this.yaw, this.pitch);

    gl.uniformMatrix4fv(this.locations.projection, false, projection);
    gl.uniformMatrix4fv(this.locations.view, false, view);
    gl.uniform1i(this.locations.hasTexture, this.hasTexture ? 1 : 0);

    if (this.texture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(this.locations.texture, 0);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.enableVertexAttribArray(this.locations.position);
    gl.vertexAttribPointer(this.locations.position, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
  }
}

const viewers = [
  new PanoramaViewer({
    canvas: document.querySelector("#leftCanvas"),
    pane: document.querySelector("#leftCanvas").closest(".viewer-pane"),
    status: document.querySelector("#leftStatus"),
    name: document.querySelector("#leftName"),
  }),
  new PanoramaViewer({
    canvas: document.querySelector("#rightCanvas"),
    pane: document.querySelector("#rightCanvas").closest(".viewer-pane"),
    status: document.querySelector("#rightStatus"),
    name: document.querySelector("#rightName"),
  }),
];

document.querySelector("#leftUpload").addEventListener("change", (event) => {
  viewers[0].loadFile(event.target.files[0]);
});

document.querySelector("#rightUpload").addEventListener("change", (event) => {
  viewers[1].loadFile(event.target.files[0]);
});

document.querySelector("#syncToggle").addEventListener("click", (event) => {
  state.linked = !state.linked;
  event.currentTarget.classList.toggle("active", state.linked);
  event.currentTarget.setAttribute("aria-pressed", String(state.linked));
  event.currentTarget.querySelector(".button-text").textContent = state.linked ? "同步" : "解绑";

  if (state.linked && state.activeViewer) {
    viewers.forEach((viewer) => {
      if (viewer !== state.activeViewer) {
        viewer.setView(state.activeViewer.yaw, state.activeViewer.pitch);
      }
    });
  }
});

document.querySelector("#resetView").addEventListener("click", () => {
  viewers.forEach((viewer) => viewer.setView(0, 0));
});

document.querySelector("#fovSlider").addEventListener("input", (event) => {
  setFov(Number(event.target.value));
});

document.querySelectorAll(".viewer-pane").forEach((pane, index) => {
  pane.addEventListener("dragover", (event) => {
    event.preventDefault();
    pane.classList.add("drag-over");
  });

  pane.addEventListener("dragleave", () => {
    pane.classList.remove("drag-over");
  });

  pane.addEventListener("drop", (event) => {
    event.preventDefault();
    pane.classList.remove("drag-over");
    viewers[index].loadFile(event.dataTransfer.files[0]);
  });
});

window.addEventListener("resize", () => {
  viewers.forEach((viewer) => viewer.resize());
});

function setFov(value) {
  state.fov = clamp(value, 35, 95);
  document.querySelector("#fovSlider").value = state.fov;
  viewers.forEach((viewer) => viewer.render());
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "WebGL shader compile failed");
  }

  return shader;
}

function createSphere(widthSegments, heightSegments) {
  const vertices = [];
  const indices = [];

  for (let y = 0; y <= heightSegments; y += 1) {
    const v = y / heightSegments;
    const phi = v * Math.PI;

    for (let x = 0; x <= widthSegments; x += 1) {
      const u = x / widthSegments;
      const theta = u * Math.PI * 2;
      vertices.push(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta),
      );
    }
  }

  for (let y = 0; y < heightSegments; y += 1) {
    for (let x = 0; x < widthSegments; x += 1) {
      const a = y * (widthSegments + 1) + x;
      const b = a + widthSegments + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  return { vertices, indices };
}

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const range = 1 / (near - far);
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (near + far) * range,
    -1,
    0,
    0,
    near * far * range * 2,
    0,
  ]);
}

function viewMatrix(yaw, pitch) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  return new Float32Array([
    cy,
    sy * sp,
    sy * cp,
    0,
    0,
    cp,
    -sp,
    0,
    -sy,
    cy * sp,
    cy * cp,
    0,
    0,
    0,
    0,
    1,
  ]);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
