import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StaticObjectsEditor } from './StaticObjectsEditor';

describe('StaticObjectsEditor', () => {
  let component: StaticObjectsEditor;
  let fixture: ComponentFixture<StaticObjectsEditor>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StaticObjectsEditor]
    }).compileComponents();

    fixture = TestBed.createComponent(StaticObjectsEditor);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
