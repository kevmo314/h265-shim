/**
 * WebGL YUV420 to RGB Renderer
 */
import type { DecodedFrame } from "./types.js";
export declare class WebGLRenderer {
    private canvas;
    private gl;
    private program;
    private textures;
    private initialized;
    constructor(canvas: HTMLCanvasElement);
    init(): boolean;
    private compileShader;
    private setupGeometry;
    private createTexture;
    render(frame: DecodedFrame): boolean;
    clear(): void;
}
export default WebGLRenderer;
//# sourceMappingURL=WebGLRenderer.d.ts.map