const state = {
  linked: true,
  fov: 70,
  activeViewer: null,
};

class PanoramaViewer {
  constructor(options) {
    this.canvas = options.canvas;
    this.context = this.canvas.getContext("2d", { alpha: false });
    this.pane = options.pane;
    this.status = options.status;
    this.name = options.name;
    this.yaw = 0;
    this.pitch = 0;
    this.source = null;
    this.isDragging = false;
    this.lastPointer = { x: 0, y: 0 };

    this.bindPointerEvents();
    this.resize();
    this.render();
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
      this.setView(this.yaw - dx * 0.006, this.pitch + dy * 0.006, true);
    });

    this.canvas.addEventListener("pointerup", (event) => {
      this.isDragging = false;
      this.canvas.releasePointerCapture(event.pointerId);
    });

    this.canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        setFov(clamp(state.fov + Math.sign(event.deltaY) * 4, 35, 95));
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
    this.status.textContent = "loading...";
    const objectUrl = URL.createObjectURL(file);

    try {
      const image = await loadImage(objectUrl);
      this.source = extractPanoramaPixels(image);
      this.name.textContent = file.name;
      this.status.textContent = this.source.wasResized ? `${file.name} (resized)` : file.name;
      this.pane.classList.add("has-image");
      this.render();
    } catch (error) {
      this.source = null;
      this.status.textContent = "load failed";
      console.error(error);
      this.render();
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayWidth = Math.max(1, this.canvas.clientWidth);
    const displayHeight = Math.max(1, this.canvas.clientHeight);
    const width = Math.min(960, Math.floor(displayWidth * dpr));
    const height = Math.min(640, Math.floor(displayHeight * dpr));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    this.render();
  }

  render() {
    const width = this.canvas.width;
    const height = this.canvas.height;
    if (!width || !height) return;

    if (!this.source) {
      drawPlaceholder(this.context, width, height);
      return;
    }

    const output = this.context.createImageData(width, height);
    const outputData = output.data;
    const { data, width: sourceWidth, height: sourceHeight } = this.source;
    const aspect = width / height;
    const tanFov = Math.tan((state.fov * Math.PI) / 360);
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);

    for (let y = 0; y < height; y += 1) {
      const ny = (1 - (2 * (y + 0.5)) / height) * tanFov;

      for (let x = 0; x < width; x += 1) {
        const nx = ((2 * (x + 0.5)) / width - 1) * tanFov * aspect;
        const invLen = 1 / Math.hypot(nx, ny, 1);
        const rx = nx * invLen;
        const ry = ny * invLen;
        const rz = invLen;

        const px = rx;
        const py = ry * cp - rz * sp;
        const pz = ry * sp + rz * cp;
        const wx = px * cy + pz * sy;
        const wy = py;
        const wz = -px * sy + pz * cy;

        let u = 0.5 + Math.atan2(wx, wz) / (2 * Math.PI);
        u -= Math.floor(u);
        const v = clamp(0.5 - Math.asin(clamp(wy, -1, 1)) / Math.PI, 0, 1);
        const sx = Math.min(sourceWidth - 1, Math.max(0, Math.floor(u * sourceWidth)));
        const syi = Math.min(sourceHeight - 1, Math.max(0, Math.floor(v * sourceHeight)));
        const sourceIndex = (syi * sourceWidth + sx) * 4;
        const outputIndex = (y * width + x) * 4;

        outputData[outputIndex] = data[sourceIndex];
        outputData[outputIndex + 1] = data[sourceIndex + 1];
        outputData[outputIndex + 2] = data[sourceIndex + 2];
        outputData[outputIndex + 3] = 255;
      }
    }

    this.context.putImageData(output, 0, 0);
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

function extractPanoramaPixels(image) {
  const originalWidth = image.naturalWidth || image.width;
  const originalHeight = image.naturalHeight || image.height;
  const maxWidth = 4096;
  const scale = originalWidth > maxWidth ? maxWidth / originalWidth : 1;
  const width = Math.max(1, Math.round(originalWidth * scale));
  const height = Math.max(1, Math.round(originalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const imageData = context.getImageData(0, 0, width, height);
  return {
    data: imageData.data,
    width,
    height,
    wasResized: scale < 1,
  };
}

function drawPlaceholder(context, width, height) {
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#111418");
  gradient.addColorStop(1, "#08090a");
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  context.strokeStyle = "rgba(255,255,255,0.06)";
  context.lineWidth = 1;
  for (let x = 0; x < width; x += 44) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }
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
