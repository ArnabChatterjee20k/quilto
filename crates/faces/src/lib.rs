//! Finds where faces are in a small picture, and nothing else about them. It runs the
//! network YuNet; `README.md` says where that comes from and how well it works.
#![deny(unsafe_code)]

mod network;
#[cfg(target_arch = "wasm32")]
mod wasm;

use network::{Network, OUTPUTS};

/// Below this it is too often an animal or a pattern.
const LEAST_CERTAINTY: f32 = 0.7;
/// Boxes that share more than this of their area are the same face.
const MOST_OVERLAP: f32 = 0.3;
/// The network halves the picture five times.
const SIDE_STEP: usize = 32;

/// A box from the forehead to the chin, in pixels. It can reach outside the picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Face {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl Face {
    fn overlap(&self, other: &Self) -> f32 {
        let across = (self.x + self.width).min(other.x + other.width) - self.x.max(other.x);
        let down = (self.y + self.height).min(other.y + other.height) - self.y.max(other.y);
        let shared = across.max(0.0) * down.max(0.0);
        shared / (self.width * self.height + other.width * other.height - shared)
    }
}

pub struct FaceFinder {
    network: Network,
}

impl FaceFinder {
    #[expect(
        clippy::new_without_default,
        reason = "it unpacks the weights, so it isn't free"
    )]
    pub fn new() -> Self {
        Self {
            network: Network::new(),
        }
    }

    /// The faces in a picture of RGBA pixels, the most certain first.
    ///
    /// # Panics
    /// If `rgba` doesn't hold `width` x `height` pixels.
    pub fn find(&self, rgba: &[u8], width: usize, height: usize) -> Vec<Face> {
        assert_eq!(
            rgba.len(),
            width * height * 4,
            "the pixels don't fit the size"
        );
        if rgba.is_empty() {
            return Vec::new();
        }
        let padded_width = width.next_multiple_of(SIDE_STEP);
        let padded_height = height.next_multiple_of(SIDE_STEP);
        let mut padded = vec![0; padded_width * padded_height * 4];
        let targets = padded.chunks_exact_mut(padded_width * 4);
        for (row, target) in rgba.chunks_exact(width * 4).zip(targets) {
            target[..row.len()].copy_from_slice(row);
        }

        let levels = self.network.run(&padded, padded_width, padded_height);
        let mut found = Vec::new();
        for (level, size) in levels.iter().zip([8.0, 16.0, 32.0]) {
            for y in 0..level.height {
                for x in 0..level.width {
                    let outputs: &[f32; OUTPUTS] = level
                        .pixel(x, y)
                        .first_chunk()
                        .expect("a square has every output");
                    let [class, object, center_x, center_y, box_width, box_height] = *outputs;
                    let certainty = (probability(class) * probability(object)).sqrt();
                    if certainty >= LEAST_CERTAINTY {
                        let (width, height) = (box_width.exp() * size, box_height.exp() * size);
                        let face = Face {
                            x: (x as f32 + center_x) * size - width / 2.0,
                            y: (y as f32 + center_y) * size - height / 2.0,
                            width,
                            height,
                        };
                        found.push((certainty, face));
                    }
                }
            }
        }
        found.sort_by(|(one, _), (other, _)| other.total_cmp(one));
        let mut faces: Vec<Face> = Vec::new();
        for (_, face) in found {
            if faces
                .iter()
                .all(|other| face.overlap(other) <= MOST_OVERLAP)
            {
                faces.push(face);
            }
        }
        faces
    }
}

fn probability(value: f32) -> f32 {
    1.0 / (1.0 + (-value).exp())
}
