//! Looks for faces that are drawn here, so the repo needs no photos of people.

use quilto_faces::{Face, FaceFinder};

type Color = [u8; 3];
const HAIR: Color = [42, 28, 20];
/// From light to dark.
const SKINS: [Color; 4] = [
    [240, 200, 168],
    [224, 172, 134],
    [138, 90, 60],
    [90, 58, 40],
];

struct Drawing {
    width: usize,
    height: usize,
    rgba: Vec<u8>,
}

impl Drawing {
    fn new(width: usize, height: usize) -> Self {
        Self {
            width,
            height,
            rgba: [127, 154, 168, 255].repeat(width * height),
        }
    }

    /// With soft edges.
    fn oval(&mut self, [x, y]: [f32; 2], [across, down]: [f32; 2], color: Color) {
        for (i, pixel) in self.rgba.chunks_exact_mut(4).enumerate() {
            let (dx, dy) = ((i % self.width) as f32 - x, (i / self.width) as f32 - y);
            let from_edge = ((dx / across).hypot(dy / down) - 1.0) * across.min(down);
            let cover = (0.5 - from_edge / 2.0).clamp(0.0, 1.0);
            for (value, color) in pixel.iter_mut().zip(color) {
                *value = (f32::from(*value) * (1.0 - cover) + f32::from(color) * cover) as u8;
            }
        }
    }

    /// `size` is half the width of the head.
    fn face(&mut self, x: f32, y: f32, size: f32, skin: Color) {
        let mut part = |dx: f32, dy: f32, across: f32, down: f32, color| {
            self.oval(
                [x + dx * size, y + dy * size],
                [across * size, down * size],
                color,
            );
        };
        part(0.0, 1.2, 0.4, 0.7, skin);
        part(0.0, -0.25, 1.02, 1.3, HAIR);
        part(0.0, 0.0, 0.85, 1.15, skin);
        for side in [-0.36, 0.36] {
            part(side, -0.32, 0.22, 0.05, HAIR);
            part(side, -0.1, 0.17, 0.09, [255; 3]);
            part(side, -0.1, 0.085, 0.09, HAIR);
        }
        part(0.0, 0.25, 0.16, 0.1, skin.map(|value| value / 5 * 4));
        part(0.0, 0.58, 0.32, 0.09, [154, 64, 56]);
    }

    fn faces(&self) -> Vec<Face> {
        FaceFinder::new().find(&self.rgba, self.width, self.height)
    }
}

fn is_at(face: &Face, x: f32, y: f32, size: f32) -> bool {
    let (middle_x, middle_y) = (face.x + face.width / 2.0, face.y + face.height / 2.0);
    (middle_x - x).abs() < size / 2.0
        && (middle_y - y).abs() < size / 2.0
        && (size..size * 2.5).contains(&face.width)
}

#[test]
fn finds_one_face_of_every_skin_color_in_pictures_of_any_size() {
    for skin in SKINS {
        for (width, height, x, y, size) in [
            (256, 256, 100.0, 100.0, 36.0),
            (171, 256, 90.0, 180.0, 30.0),
            (255, 143, 60.0, 70.0, 28.0),
        ] {
            let mut drawing = Drawing::new(width, height);
            drawing.face(x, y, size, skin);
            let faces = drawing.faces();
            assert!(
                faces.len() == 1 && is_at(&faces[0], x, y, size),
                "{skin:?} in {width} x {height}: {faces:?}"
            );
        }
    }
}

#[test]
fn finds_every_face_once() {
    let mut drawing = Drawing::new(256, 192);
    let places = [
        (50.0, 60.0, 26.0),
        (128.0, 120.0, 32.0),
        (210.0, 60.0, 22.0),
    ];
    for ((x, y, size), skin) in places.into_iter().zip(SKINS) {
        drawing.face(x, y, size, skin);
    }
    let faces = drawing.faces();
    assert_eq!(faces.len(), 3, "{faces:?}");
    for (x, y, size) in places {
        assert!(
            faces.iter().any(|face| is_at(face, x, y, size)),
            "{faces:?}"
        );
    }
}

#[test]
fn finds_nobody_where_nobody_is() {
    let mut balls = Drawing::new(256, 192);
    for (i, skin) in SKINS.into_iter().enumerate() {
        balls.oval([40.0 + 55.0 * i as f32, 90.0], [22.0, 30.0], skin);
    }
    for drawing in [
        Drawing::new(0, 0),
        Drawing::new(1, 1),
        Drawing::new(256, 1),
        Drawing::new(200, 256),
        balls,
    ] {
        assert_eq!(drawing.faces(), []);
    }
}

#[test]
#[should_panic(expected = "the pixels don't fit the size")]
fn refuses_pixels_of_another_size() {
    FaceFinder::new().find(&[0; 12], 2, 2);
}
