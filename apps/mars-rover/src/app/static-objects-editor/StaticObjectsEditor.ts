import { Component, effect, inject, input, signal } from '@angular/core';
import { debounce, FormField, form, submit, validateStandardSchema } from '@angular/forms/signals';
import { RenameStaticObjectsSchema, type RenameStaticObjectsDto } from '@mars-rover/mars-rover-shared';
import { Router, RouterLink } from '@angular/router';

import '@babylonjs/loaders/glTF';
import { StaticObjectsEditorCanvas } from '../static-objects-editor-canvas/StaticObjectsEditorCanvas';
import { StaticObjectsEditorStore } from './StaticObjectsEditorStore';
import { ToolbarComponent } from '../toolbar/toolbar.component';

@Component({
  selector: 'app-static-objects-editor',
  imports: [RouterLink, FormField, StaticObjectsEditorCanvas, ToolbarComponent],
  templateUrl: './StaticObjectsEditor.html',
  styleUrl: './StaticObjectsEditor.css',
  providers: [StaticObjectsEditorStore],
})
export class StaticObjectsEditor {
  protected readonly store = inject(StaticObjectsEditorStore);
  private readonly router = inject(Router);
  readonly staticObjectsId = input.required<string>();

  protected selectedStableIndex = signal<string | null>(null);
  protected selectedType = signal<'node' | 'edge' | null>(null);
  protected selectionToolbarPosition = signal<{ left: number; top: number } | null>(null);
  protected readonly staticObjects = this.store.staticObjects;

  /**
   * The rename form is validated with the *same* zod schema the backend uses
   * for `PATCH /static-objects/:id/rename` (shared via @mars-rover/mars-rover-shared).
   */
  private readonly renameModel = signal<RenameStaticObjectsDto>({ name: '' });
  protected readonly renameForm = form(this.renameModel, (path) => {
    validateStandardSchema(path, RenameStaticObjectsSchema);
    debounce(path.name, 'blur');
  });

  private readonly syncRenameModel = effect(() => {
    this.renameModel.set({ name: this.staticObjects()?.name ?? '' });
  });

  protected submitRename() {
    if (!this.renameForm().dirty()) {
      return;
    }
    submit(this.renameForm, async (form) => {
      await this.store.rename(form().value().name);
    });
  }

  protected resetRename() {
    this.renameModel.set({ name: this.staticObjects()?.name ?? '' });
    this.renameForm().reset();
  }

  updateSelectionToolbarPosition(position: { left: number; top: number } | null) {
    this.selectionToolbarPosition.set(position);
  }

  updateSelectedElement(selection: { stableIndex: string; type: 'node' | 'edge' } | null) {
    if (selection) {
      this.selectedStableIndex.set(selection.stableIndex);
      this.selectedType.set(selection.type);
    } else {
      this.selectedStableIndex.set(null);
      this.selectedType.set(null);
    }
  }

  async deleteSelectedElement() {
    const stableIndex = this.selectedStableIndex();
    const type = this.selectedType();
    if (!stableIndex || !type) {
      return;
    }

    try {
      if (type === 'node') {
        await this.store.deleteNode(stableIndex);
      } else {
        await this.store.deleteEdge(stableIndex);
      }
      this.selectedStableIndex.set(null);
      this.selectedType.set(null);
      this.selectionToolbarPosition.set(null);
    } catch (error) {
      console.error('Delete failed:', error);
    }
  }

  async startSimulation() {
    await this.store.startSimulation();
    this.router.navigate(['/runtime', this.staticObjectsId()]);
  }
}
