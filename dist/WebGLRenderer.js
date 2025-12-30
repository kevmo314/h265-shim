/**
 * WebGL YUV420 to RGB Renderer
 */
const VERTEX_SHADER = `
    attribute vec2 a_position;
    attribute vec2 a_texCoord;
    varying vec2 v_texCoord;

    void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
        v_texCoord = a_texCoord;
    }
`;
const FRAGMENT_SHADER = `
    precision mediump float;

    varying vec2 v_texCoord;

    uniform sampler2D u_textureY;
    uniform sampler2D u_textureU;
    uniform sampler2D u_textureV;

    void main() {
        // Limited range: Y 16-235, UV 16-240
        float y = (texture2D(u_textureY, v_texCoord).r - 0.0627) * 1.164;
        float u = (texture2D(u_textureU, v_texCoord).r - 0.5) * 1.138;
        float v = (texture2D(u_textureV, v_texCoord).r - 0.5) * 1.138;

        // BT.601 limited range to RGB
        gl_FragColor = vec4(
            clamp(y + 1.596 * v, 0.0, 1.0),
            clamp(y - 0.391 * u - 0.813 * v, 0.0, 1.0),
            clamp(y + 2.018 * u, 0.0, 1.0),
            1.0
        );
    }
`;
export class WebGLRenderer {
    constructor(canvas) {
        this.gl = null;
        this.program = null;
        this.textures = { y: null, u: null, v: null };
        this.initialized = false;
        this.canvas = canvas;
    }
    init() {
        if (this.initialized)
            return true;
        const gl = this.canvas.getContext("webgl", {
            antialias: false,
            depth: false,
            stencil: false,
            alpha: false,
            preserveDrawingBuffer: false,
        });
        if (!gl) {
            console.error("WebGL not supported");
            return false;
        }
        this.gl = gl;
        const vertexShader = this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
        const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
        if (!vertexShader || !fragmentShader) {
            return false;
        }
        this.program = gl.createProgram();
        if (!this.program)
            return false;
        gl.attachShader(this.program, vertexShader);
        gl.attachShader(this.program, fragmentShader);
        gl.linkProgram(this.program);
        if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
            console.error("Program link error:", gl.getProgramInfoLog(this.program));
            return false;
        }
        gl.useProgram(this.program);
        this.setupGeometry();
        this.textures.y = this.createTexture(0);
        this.textures.u = this.createTexture(1);
        this.textures.v = this.createTexture(2);
        gl.uniform1i(gl.getUniformLocation(this.program, "u_textureY"), 0);
        gl.uniform1i(gl.getUniformLocation(this.program, "u_textureU"), 1);
        gl.uniform1i(gl.getUniformLocation(this.program, "u_textureV"), 2);
        this.initialized = true;
        return true;
    }
    compileShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        if (!shader)
            return null;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.error("Shader compile error:", gl.getShaderInfoLog(shader));
            gl.deleteShader(shader);
            return null;
        }
        return shader;
    }
    setupGeometry() {
        const gl = this.gl;
        const positions = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
        const texCoords = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]);
        const posBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
        const posLoc = gl.getAttribLocation(this.program, "a_position");
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
        const texBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, texBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, texCoords, gl.STATIC_DRAW);
        const texLoc = gl.getAttribLocation(this.program, "a_texCoord");
        gl.enableVertexAttribArray(texLoc);
        gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);
    }
    createTexture(unit) {
        const gl = this.gl;
        gl.activeTexture(gl.TEXTURE0 + unit);
        const texture = gl.createTexture();
        if (!texture)
            return null;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return texture;
    }
    render(frame) {
        if (!this.initialized) {
            if (!this.init())
                return false;
        }
        const gl = this.gl;
        const { width, height } = frame;
        if (this.canvas.width !== width || this.canvas.height !== height) {
            this.canvas.width = width;
            this.canvas.height = height;
            gl.viewport(0, 0, width, height);
        }
        // Use actual chroma dimensions if available, otherwise assume YUV420
        const chromaWidth = frame.chromaWidth ?? width >> 1;
        const chromaHeight = frame.chromaHeight ?? height >> 1;
        const yData = frame.getY();
        const uData = frame.getU();
        const vData = frame.getV();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.textures.y);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, width, height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, yData);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.textures.u);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, chromaWidth, chromaHeight, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, uData);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.textures.v);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, chromaWidth, chromaHeight, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, vData);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return true;
    }
    clear() {
        if (this.gl) {
            this.gl.clearColor(0, 0, 0, 1);
            this.gl.clear(this.gl.COLOR_BUFFER_BIT);
        }
    }
}
export default WebGLRenderer;
//# sourceMappingURL=WebGLRenderer.js.map