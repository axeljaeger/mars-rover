/** Binary min-heap of (node, priority) with lazy deletion (duplicates allowed). */
export class MinHeap {
  private nodes: number[] = [];
  private priorities: number[] = [];

  get size() {
    return this.nodes.length;
  }

  push(node: number, priority: number) {
    const { nodes, priorities } = this;
    let k = nodes.length;
    nodes.push(node);
    priorities.push(priority);
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (priorities[parent] <= priority) break;
      nodes[k] = nodes[parent];
      priorities[k] = priorities[parent];
      k = parent;
    }
    nodes[k] = node;
    priorities[k] = priority;
  }

  pop(): number {
    const { nodes, priorities } = this;
    const top = nodes[0];
    const lastNode = nodes.pop() as number;
    const lastPriority = priorities.pop() as number;
    const size = nodes.length;
    if (size === 0) return top;
    let k = 0;
    for (;;) {
      let child = 2 * k + 1;
      if (child >= size) break;
      if (child + 1 < size && priorities[child + 1] < priorities[child]) child++;
      if (priorities[child] >= lastPriority) break;
      nodes[k] = nodes[child];
      priorities[k] = priorities[child];
      k = child;
    }
    nodes[k] = lastNode;
    priorities[k] = lastPriority;
    return top;
  }
}
