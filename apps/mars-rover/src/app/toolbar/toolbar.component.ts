import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';

export type ToolMode = 'select' | 'add' | 'edge';

@Component({
  selector: 'app-toolbar',
  standalone: true,
  templateUrl: './toolbar.component.html',
  styleUrls: ['./toolbar.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ToolbarComponent {
  public readonly selectedTool = input.required<ToolMode>();
  public readonly selectTool = output<ToolMode>();
}