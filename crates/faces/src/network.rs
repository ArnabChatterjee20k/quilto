//! YuNet: a convolution, then pairs of a 1 x 1 convolution and a 3 x 3 one per channel.
//! Pictures are stored pixel by pixel, with all channels of a pixel next to each other.

/// 16-bit floating point numbers, written by `web/convert-weights.ts`.
const WEIGHTS: &[u8] = include_bytes!("weights.f16");
/// The compiler turns loops over this many numbers into SIMD.
const LANES: usize = 8;
const FIRST_CHANNELS: usize = 16;
const CHANNELS: usize = 64;
/// Class, object, and the box's center and size.
pub const OUTPUTS: usize = 6;

/// `channels` is a multiple of `LANES`.
#[derive(Clone)]
pub struct Picture {
    pub width: usize,
    pub height: usize,
    channels: usize,
    values: Vec<f32>,
}

impl Picture {
    fn new(width: usize, height: usize, channels: usize) -> Self {
        Self {
            width,
            height,
            channels,
            values: vec![0.0; width * height * channels],
        }
    }

    pub fn pixel(&self, x: usize, y: usize) -> &[f32] {
        &self.values[(y * self.width + x) * self.channels..][..self.channels]
    }

    fn without_negatives(mut self) -> Self {
        for value in &mut self.values {
            *value = value.max(0.0);
        }
        self
    }

    /// Half as large, with the largest of every four values.
    fn halved(&self) -> Self {
        let mut half = Self::new(self.width / 2, self.height / 2, self.channels);
        for (i, target) in half.values.chunks_exact_mut(self.channels).enumerate() {
            let (x, y) = (i % half.width * 2, i / half.width * 2);
            target.copy_from_slice(self.pixel(x, y));
            for (x, y) in [(x + 1, y), (x, y + 1), (x + 1, y + 1)] {
                for (value, &other) in target.iter_mut().zip(self.pixel(x, y)) {
                    *value = value.max(other);
                }
            }
        }
        half
    }

    /// Adds a picture of half the size, enlarged without smoothing.
    fn plus_enlarged(mut self, half: &Self) -> Self {
        for (i, target) in self.values.chunks_exact_mut(self.channels).enumerate() {
            let other = half.pixel(i % self.width / 2, i / self.width / 2);
            for (value, other) in target.iter_mut().zip(other) {
                *value += other;
            }
        }
        self
    }
}

struct Weights(std::slice::ChunksExact<'static, u8>);

impl Weights {
    fn take(&mut self, count: usize) -> Vec<f32> {
        let numbers: Vec<f32> = self
            .0
            .by_ref()
            .take(count)
            .map(|bytes| from_half(u16::from_le_bytes([bytes[0], bytes[1]])))
            .collect();
        assert_eq!(numbers.len(), count, "weights are missing");
        numbers
    }
}

fn from_half(bits: u16) -> f32 {
    let sign = if bits >> 15 == 1 { -1.0 } else { 1.0 };
    let exponent = i32::from(bits >> 10 & 31);
    let fraction = f32::from(bits & 1023) / 1024.0;
    if exponent == 0 {
        sign * fraction * 2f32.powi(-14)
    } else {
        sign * (1.0 + fraction) * 2f32.powi(exponent - 15)
    }
}

/// A 1 x 1 convolution, then a 3 x 3 one that keeps the channels apart.
struct Pair {
    /// For each group of `LANES` outputs, their weights for every input.
    mixing: Vec<[f32; LANES]>,
    mixing_bias: Vec<f32>,
    /// All channels for each of the 9 places.
    around: Vec<f32>,
    around_bias: Vec<f32>,
}

impl Pair {
    /// Outputs that fill up the last group of `LANES` are always 0.
    fn new(weights: &mut Weights, inputs: usize, outputs: usize) -> Self {
        let channels = outputs.next_multiple_of(LANES);
        let mut take = |per_output: usize| {
            let mut numbers = weights.take(outputs * per_output);
            numbers.resize(channels * per_output, 0.0);
            numbers
        };
        let (mixing, mixing_bias) = (take(inputs), take(1));
        let (around, around_bias) = (take(9), take(1));
        Self {
            mixing: (0..channels / LANES * inputs)
                .map(|i| {
                    let (group, input) = (i / inputs, i % inputs);
                    std::array::from_fn(|lane| mixing[(group * LANES + lane) * inputs + input])
                })
                .collect(),
            mixing_bias,
            around: (0..9 * channels)
                .map(|i| around[i % channels * 9 + i / channels])
                .collect(),
            around_bias,
        }
    }

    fn run(&self, picture: &Picture) -> Picture {
        self.look_around(&self.mix(picture))
    }

    fn mix(&self, picture: &Picture) -> Picture {
        let channels = self.mixing_bias.len();
        let mut mixed = Picture::new(picture.width, picture.height, channels);
        let targets = mixed.values.chunks_exact_mut(channels);
        for (target, inputs) in targets.zip(picture.values.chunks_exact(picture.channels)) {
            let (targets, _) = target.as_chunks_mut::<LANES>();
            let (biases, _) = self.mixing_bias.as_chunks::<LANES>();
            let groups = self.mixing.chunks_exact(picture.channels);
            for ((target, bias), weights) in targets.iter_mut().zip(biases).zip(groups) {
                let mut sums = *bias;
                for (input, weights) in inputs.iter().zip(weights) {
                    for (sum, weight) in sums.iter_mut().zip(weights) {
                        *sum += input * weight;
                    }
                }
                *target = sums;
            }
        }
        mixed
    }

    fn look_around(&self, picture: &Picture) -> Picture {
        let channels = picture.channels;
        let mut result = Picture::new(picture.width, picture.height, channels);
        for (i, target) in result.values.chunks_exact_mut(channels).enumerate() {
            let (x, y) = (i % picture.width, i / picture.width);
            target.copy_from_slice(&self.around_bias);
            for (place, weights) in self.around.chunks_exact(channels).enumerate() {
                if let Some((x, y)) = neighbor(x, y, place, picture.width, picture.height) {
                    for ((sum, input), weight) in
                        target.iter_mut().zip(picture.pixel(x, y)).zip(weights)
                    {
                        *sum += input * weight;
                    }
                }
            }
        }
        result
    }
}

/// One of the 9 places around a pixel, or nothing outside the picture, where everything counts as 0.
fn neighbor(
    x: usize,
    y: usize,
    place: usize,
    width: usize,
    height: usize,
) -> Option<(usize, usize)> {
    let (x, y) = (
        (x + place % 3).checked_sub(1)?,
        (y + place / 3).checked_sub(1)?,
    );
    (x < width && y < height).then_some((x, y))
}

pub struct Network {
    /// For each output, 9 places of blue, then of green and red.
    first: Vec<f32>,
    first_bias: Vec<f32>,
    /// Every stage after the first halves the picture.
    stages: [Vec<Pair>; 5],
    /// From the smallest picture to the largest, the other way round than the next two.
    merging: [Pair; 3],
    shared: [Pair; 3],
    outputs: [Pair; 3],
}

impl Network {
    pub fn new() -> Self {
        let weights = &mut Weights(WEIGHTS.chunks_exact(2));
        let wide = |weights: &mut Weights| Pair::new(weights, CHANNELS, CHANNELS);
        // The weights are in the order of these fields.
        let network = Self {
            first: weights.take(FIRST_CHANNELS * 3 * 9),
            first_bias: weights.take(FIRST_CHANNELS),
            stages: [
                vec![Pair::new(weights, FIRST_CHANNELS, FIRST_CHANNELS)],
                vec![
                    Pair::new(weights, FIRST_CHANNELS, FIRST_CHANNELS),
                    Pair::new(weights, FIRST_CHANNELS, CHANNELS),
                    wide(weights),
                    wide(weights),
                ],
                vec![wide(weights), wide(weights)],
                vec![wide(weights), wide(weights)],
                vec![wide(weights), wide(weights)],
            ],
            merging: std::array::from_fn(|_| wide(weights)),
            shared: std::array::from_fn(|_| wide(weights)),
            outputs: std::array::from_fn(|_| Pair::new(weights, CHANNELS, OUTPUTS)),
        };
        assert_eq!(weights.0.len(), 0, "weights are left over");
        network
    }

    /// What was found in squares of 8, 16 and 32 pixels. Both sides must be multiples of 32.
    pub fn run(&self, rgba: &[u8], width: usize, height: usize) -> [Picture; 3] {
        let picture = self.first_layer(rgba, width, height);
        let picture = run_all(&self.stages[0], picture);
        let picture = run_all(&self.stages[1], picture.halved());
        let large = run_all(&self.stages[2], picture.halved());
        let middle = run_all(&self.stages[3], large.halved());
        let small = run_all(&self.stages[4], middle.halved());

        let [merge_small, merge_middle, merge_large] = &self.merging;
        let small = merge_small.run(&small).without_negatives();
        let middle = merge_middle
            .run(&middle.plus_enlarged(&small))
            .without_negatives();
        let large = merge_large
            .run(&large.plus_enlarged(&middle))
            .without_negatives();

        let pictures = [large, middle, small];
        std::array::from_fn(|level| {
            let shared = self.shared[level].run(&pictures[level]).without_negatives();
            self.outputs[level].run(&shared)
        })
    }

    /// A 3 x 3 convolution at every second pixel.
    fn first_layer(&self, rgba: &[u8], width: usize, height: usize) -> Picture {
        let mut result = Picture::new(width / 2, height / 2, FIRST_CHANNELS);
        for (i, target) in result.values.chunks_exact_mut(FIRST_CHANNELS).enumerate() {
            let (x, y) = (i % (width / 2) * 2, i / (width / 2) * 2);
            let mut around = [0.0; 27];
            for place in 0..9 {
                if let Some((x, y)) = neighbor(x, y, place, width, height) {
                    for color in 0..3 {
                        around[color * 9 + place] = rgba[(y * width + x) * 4 + 2 - color].into();
                    }
                }
            }
            let weights = self.first.chunks_exact(27).zip(&self.first_bias);
            for (value, (weights, bias)) in target.iter_mut().zip(weights) {
                *value = bias + around.iter().zip(weights).map(|(a, b)| a * b).sum::<f32>();
            }
        }
        result.without_negatives()
    }
}

fn run_all(pairs: &[Pair], picture: Picture) -> Picture {
    pairs.iter().fold(picture, |picture, pair| {
        pair.run(&picture).without_negatives()
    })
}
