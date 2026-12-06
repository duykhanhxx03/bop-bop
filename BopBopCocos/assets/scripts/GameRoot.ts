import { _decorator, Component, Label } from 'cc';
import { ALL_ENTITY_DEFS } from './core/Catalog';
import { Assets } from './game/Assets';
import { GameController } from './game/GameController';
import { Lens } from './game/Lens';
import { makeNode, place } from './game/NodeKit';
import { Viewport } from './game/Viewport';
import { AudioService } from './services/AudioService';
import { SaveData } from './services/SaveData';

const { ccclass } = _decorator;

/**
 * Entry point: attach to a node under the scene's Canvas. Loads the assets, builds the
 * whole game in code and drives it every frame.
 */
@ccclass('GameRoot')
export class GameRoot extends Component {
    private controller: GameController | null = null;
    private viewport: Viewport | null = null;

    async start(): Promise<void> {
        // Everything is laid out in game space under this root; the viewport keeps it
        // fitted to the screen.
        const root = makeNode('Root', this.node);
        const viewport = this.viewport = new Viewport(root);

        const loading = makeNode('Loading', root, 0, 0, 0, 0, 0.5, 0.5).addComponent(Label);
        loading.fontSize = 40;
        loading.string = 'Loading 0%';
        viewport.onChange(() => { if (loading.isValid) place(loading.node, viewport.centerX, viewport.centerY); });

        const assets = new Assets();
        try {
            await assets.loadAll(ALL_ENTITY_DEFS.map((d) => d.texture), (p) => {
                loading.string = `Loading ${Math.round(p * 100)}%`;
            });
        } catch (err) {
            loading.string = 'Failed to load the game.';
            console.error(err);
            return;
        }
        loading.node.destroy();

        const save = new SaveData();
        const audio = new AudioService(this.node, assets.audio, save);
        // The world is seen through a lens when its shader is there; the lens goes under everything.
        let lens: Lens | null = null;
        try {
            if (assets.lensEffect) lens = new Lens(root, assets.lensEffect, viewport);
        } catch (err) {
            console.warn('Lens not available', err);
        }
        this.controller = new GameController(root, assets, viewport, save, audio, lens);
    }

    update(dt: number): void {
        this.controller?.tick(dt);
    }

    onDestroy(): void {
        this.viewport?.destroy();
        this.controller?.destroy();
    }
}
