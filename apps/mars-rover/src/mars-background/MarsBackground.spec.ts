import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MarsBackground } from './MarsBackground';

describe('MarsBackground', () => {
  let component: MarsBackground;
  let fixture: ComponentFixture<MarsBackground>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MarsBackground]
    }).compileComponents();

    fixture = TestBed.createComponent(MarsBackground);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
