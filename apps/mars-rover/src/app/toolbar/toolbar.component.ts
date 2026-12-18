import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import type { ToolMode } from '../static-objects-editor/StaticObjectsEditorStore';
import { HudButton, HudPanel } from '@mars-rover/ui';

@Component({
  selector: 'app-toolbar',
  templateUrl: './toolbar.component.html',
  styleUrl: './toolbar.component.css',
  imports: [HudButton],
  hostDirectives: [HudPanel],
  host: { role: 'toolbar', 'aria-orientation': 'vertical' },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ToolbarComponent {
  public readonly selectedTool = input.required<ToolMode>();

  protected readonly tools: readonly { mode: ToolMode; icon: string; label: string }[] = [
    { mode: 'select', icon: 'arrow_selector_tool', label: 'Select' },
    { mode: 'add', icon: 'add_circle', label: 'Add node' },
    { mode: 'edge', icon: 'link', label: 'Connect nodes' },
  ];
  public readonly selectTool = output<ToolMode>();
}