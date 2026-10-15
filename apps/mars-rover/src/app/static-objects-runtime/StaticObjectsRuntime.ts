import { Component, inject, input, signal, type OnInit, type OnDestroy, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { MarsStore } from '../static-objects-editor/StaticObjectsStore';
import { ApiOptionsService } from '../api-options.service';
import { StaticObjectsRuntimeCanvas } from './StaticObjectsRuntimeCanvas';
import { staticObjectsControllerDriveToNode } from '@mars-rover-api';

@Component({
  selector: 'app-static-objects-runtime',
  standalone: true,
  imports: [StaticObjectsRuntimeCanvas],
  templateUrl: './StaticObjectsRuntime.html',
  styleUrl: './StaticObjectsRuntime.css',
  providers: [MarsStore],
})
export class StaticObjectsRuntime implements OnInit, OnDestroy {
  readonly staticObjectsId = input.required<string>();

  protected store = inject(MarsStore);
  private router = inject(Router);
  private optionsService = inject(ApiOptionsService);

  private eventSource: EventSource | null = null;
  
  protected vehiclePosition = signal<{ x: number; y: number; angle: number } | null>(null);
  protected targetNodeId = signal<string | null>(null);

  private runtimeCanvas = viewChild.required(StaticObjectsRuntimeCanvas);

  ngOnInit(): void {
    // Load static objects to setup store state
    this.store.loadStaticObjects(this.staticObjectsId());

    // Connect to Live SSE Stream for vehicle updates
    const streamUrl = `/api/static-objects/${this.staticObjectsId()}/simulation/stream`;
    console.log('Connecting to simulation stream:', streamUrl);
    
    this.eventSource = new EventSource(streamUrl);

    this.eventSource.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'vehicle-position') {
          this.vehiclePosition.set({
            x: payload.x,
            y: payload.y,
            angle: payload.angle
          });
          this.targetNodeId.set(payload.targetNodeId);
          this.runtimeCanvas().highlightNode(payload.targetNodeId);
        }
      } catch (err) {
        console.error('Failed to parse simulation SSE stream payload:', err);
      }
    };

    this.eventSource.onerror = (err) => {
      console.error('SSE connection error:', err);
    };
  }

  async onNodeSelected(nodeId: string) {
    console.log('Selected target node for vehicle:', nodeId);
    try {
      await staticObjectsControllerDriveToNode({
        ...this.optionsService.options,
        path: {
          id: this.staticObjectsId()
        },
        body: {
          targetNodeId: nodeId
        }
      });
      this.runtimeCanvas().highlightNode(nodeId);
    } catch (err) {
      console.error('Failed to command vehicle drive:', err);
    }
  }

  closeRuntime(): void {
    this.router.navigate(['/maps']);
  }

  ngOnDestroy(): void {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }
}
