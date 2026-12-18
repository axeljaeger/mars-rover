import { Component, effect, inject, input, signal } from '@angular/core';
import { debounce, FormField, form, submit, validateStandardSchema } from '@angular/forms/signals';
import { RenameStaticObjectsSchema, type RenameStaticObjectsDto } from '@mars-rover/mars-rover-shared';
import { Router, RouterLink } from '@angular/router';

import { StaticObjectsEditorCanvas, type MapSelection } from '../static-objects-editor-canvas/StaticObjectsEditorCanvas';
import { StaticObjectsEditorStore } from './StaticObjectsEditorStore';
import { registerEditorTools } from './editor.webmcp';
import { ToolbarComponent } from '../toolbar/toolbar.component';
import { HudButton, HudPanel } from '@mars-rover/ui';

@Component({
  selector: 'app-static-objects-editor',
  imports: [RouterLink, FormField, StaticObjectsEditorCanvas, ToolbarComponent, HudButton, HudPanel],
  templateUrl: './StaticObjectsEditor.html',
  styleUrl: './StaticObjectsEditor.css',
  providers: [StaticObjectsEditorStore],
})
export class StaticObjectsEditor {
  protected readonly store = inject(StaticObjectsEditorStore);
  private readonly router = inject(Router);

  constructor() {
    registerEditorTools();
  }
  readonly staticObjectsId = input.required<string>();

  protected readonly selection = signal<MapSelection | null>(null);
  protected readonly selectionToolbarPosition = signal<{ left: number; top: number } | null>(null);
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

  protected async deleteSelection() {
    const selection = this.selection();
    if (!selection) return;
    if (selection.type === 'node') {
      await this.store.deleteNode(selection.stableIndex);
    } else {
      await this.store.deleteEdge(selection.stableIndex);
    }
    this.selection.set(null);
    this.selectionToolbarPosition.set(null);
  }

  protected async startSimulation() {
    await this.store.startSimulation();
    await this.router.navigate(['/runtime', this.staticObjectsId()]);
  }
}
