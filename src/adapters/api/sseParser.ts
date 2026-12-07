export interface SseEvent {
  event?: string;
  data: string;
  id?: string;
}

/** Incremental Server-Sent Events parser；空行终止一个事件。 */
export class SseParser {
  private buffer = '';
  private data: string[] = [];
  private eventName?: string;
  private eventId?: string;

  push(text: string): SseEvent[] {
    this.buffer += text;
    const events: SseEvent[] = [];
    let index = this.buffer.indexOf('\n');
    while (index >= 0) {
      let line = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line === '') {
        const event = this.dispatch();
        if (event) events.push(event);
      } else {
        this.consume(line);
      }
      index = this.buffer.indexOf('\n');
    }
    return events;
  }

  flush(): SseEvent[] {
    const events: SseEvent[] = [];
    if (this.buffer.length > 0) {
      let line = this.buffer;
      this.buffer = '';
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line) this.consume(line);
    }
    const event = this.dispatch();
    if (event) events.push(event);
    return events;
  }

  private consume(line: string): void {
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') this.data.push(value);
    else if (field === 'event') this.eventName = value;
    else if (field === 'id') this.eventId = value;
  }

  private dispatch(): SseEvent | null {
    if (!this.data.length) {
      this.eventName = undefined;
      return null;
    }
    const event = {
      data: this.data.join('\n'),
      event: this.eventName,
      id: this.eventId,
    };
    this.data = [];
    this.eventName = undefined;
    return event;
  }
}
