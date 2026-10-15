import {
  type AfterViewInit,
  Component,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { debounce, FormField, form, submit } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';

import '@babylonjs/loaders/glTF';
import { StaticObjectsEditorCanvas } from '../static-objects-editor-canvas/StaticObjectsEditorCanvas';
import { MarsStore } from './StaticObjectsStore';
import { ToolbarComponent } from '../toolbar/toolbar.component';

@Component({
  selector: 'app-static-objects-editor',
  standalone: true,
  imports: [RouterLink, FormField, StaticObjectsEditorCanvas, ToolbarComponent],
  templateUrl: './StaticObjectsEditor.html',
  styleUrl: './StaticObjectsEditor.css',
  providers: [MarsStore],
})
export class StaticObjectsEditor implements AfterViewInit {
  protected store = inject(MarsStore);
  private router = inject(Router);
  public staticObjectsId = input.required<string>();

  toolMode = this.store.toolMode;

  ngAfterViewInit(): void {
    this.store.loadStaticObjects(this.staticObjectsId());
  }

  protected staticObjectsName = signal<string>('');
  protected selectedStableIndex = signal<string | null>(null);
  protected selectedType = signal<'node' | 'edge' | null>(null);
  protected canvasReloadToken = signal(0);
  protected selectionToolbarPosition = signal<{ left: number; top: number } | null>(null);
  staticObjectsForm = form(this.staticObjectsName, (path) => debounce(path, 'blur'));
  staticObjects = this.store.staticObjects;
  initStaticObjects = effect(() => {
    this.staticObjectsName.set(this.staticObjects()?.name as string);
  });
  submitChanges() {
    submit(this.staticObjectsForm, async (form) => {
      this.store.renameStaticObjects(this.staticObjectsId(), form().value());
    });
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
        await this.store.deleteNode(this.staticObjectsId(), stableIndex);
      } else {
        await this.store.deleteEdge(this.staticObjectsId(), stableIndex);
      }
      this.canvasReloadToken.update((value) => value + 1);
      this.selectedStableIndex.set(null);
      this.selectedType.set(null);
      this.selectionToolbarPosition.set(null);
    } catch (error) {
      console.error('Delete failed:', error);
    }
  }

  async startSimulation() {
    await this.store.startSimulation(this.staticObjectsId());
    this.router.navigate(['/runtime', this.staticObjectsId()]);
  }
}
