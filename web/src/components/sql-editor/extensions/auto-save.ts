/**
 * 编辑器变更生命周期
 *
 * 首次变更通知 dirty，停止输入后统一读取并保存内容。
 */

import { type ViewUpdate, ViewPlugin } from "@codemirror/view";
import { type Extension } from "@codemirror/state";

type DirtyCallback = () => void;
type SaveCallback = (content: string) => void;

export function autoSaveExtension(
  onDirty: DirtyCallback,
  onSave: SaveCallback,
  debounceMs = 800
): Extension {
  return ViewPlugin.fromClass(
    class {
      private dirty = false;
      private timer: ReturnType<typeof setTimeout> | null = null;

      update(update: ViewUpdate) {
        if (!update.docChanged) return;

        if (!this.dirty) {
          this.dirty = true;
          onDirty();
        }
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          this.timer = null;
          this.dirty = false;
          onSave(update.state.doc.toString());
        }, debounceMs);
      }

      destroy() {
        if (this.timer) clearTimeout(this.timer);
      }
    }
  );
}
