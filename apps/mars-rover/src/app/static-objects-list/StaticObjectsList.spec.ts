import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StaticObjectsList } from './StaticObjectsList';

describe('StaticObjectsList', () => {
  let component: StaticObjectsList;
  let fixture: ComponentFixture<StaticObjectsList>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StaticObjectsList]
    }).compileComponents();

    fixture = TestBed.createComponent(StaticObjectsList);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
