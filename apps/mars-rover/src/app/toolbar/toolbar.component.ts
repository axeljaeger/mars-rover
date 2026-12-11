import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import type { ToolMode } from '../static-objects-editor/StaticObjectsEditorStore';

@Component({
  selector: 'app-toolbar',
  templateUrl: './toolbar.component.html',
  styleUrls: ['./toolbar.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ToolbarComponent {
  public readonly selectedTool = input.required<ToolMode>();
  public readonly selectTool = output<ToolMode>();
}